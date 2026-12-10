import {
  isStaffIdleTimeoutHours,
  SUPPORT_SESSION_ENDED_MESSAGE,
  type OrganisationStatus,
  type Role,
} from '@aos/shared';
import type { FastifyRequest } from 'fastify';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../audit/audit';
import type { Actor } from '../context';
import type { Database, GlobalDb } from '../db/database';
import { AppError } from '../errors';
import { findActiveMembership, runInOrganisation } from './organisation-scope';
import { readSessionToken } from './session-cookie';
import { createToken, hashToken } from './tokens';

/**
 * A signed-in member of staff, with the status of the organisation they act
 * in. The route pipeline refuses changes when it is `suspended`.
 */
export interface MemberSessionActor extends Actor {
  kind: 'member';
  organisationStatus: OrganisationStatus;
}

/**
 * Admissions OS support in a support session (docs/12-platform-admin.md,
 * "Support sessions"): one organisation, read only, until `accessEndsAt`. It
 * reads with the owner's permissions, and the route pipeline refuses every
 * change and audits every request. It never names the member of our staff.
 */
export interface SupportSessionActor extends Actor {
  kind: 'support';
  organisationStatus: OrganisationStatus;
  supportAccessRequestId: string;
  accessEndsAt: Date;
}

/** Whoever a staff app session belongs to. */
export type StaffSessionActor = MemberSessionActor | SupportSessionActor;

/**
 * The role a support session reads with. The route pipeline lets it run reads
 * only, so this decides what it may read, never what it may change.
 */
export const SUPPORT_SESSION_ROLE: Role = 'owner';

/**
 * Turns a request into the person acting, or null when nobody is signed in.
 * The organisation and role come from the server-side session and membership,
 * never from anything the client sends.
 */
export type SessionResolver = (request: FastifyRequest) => Promise<StaffSessionActor | null>;

/** The current time. Passed in so tests can control it. */
export type Clock = () => Date;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Staff are signed out after this long without a request (docs/08-security-soc2.md). */
export const STAFF_IDLE_TIMEOUT_MS = 12 * HOUR_MS;
/** Staff sign in again after this long, active or not. */
export const STAFF_ABSOLUTE_LIFETIME_MS = 7 * DAY_MS;
/** Between the password and the two-factor code. Long enough to open an authenticator app. */
export const PENDING_SESSION_LIFETIME_MS = 10 * MINUTE_MS;
/** From creating a TOTP secret to confirming it with a code. */
export const ENROLMENT_WINDOW_MS = 10 * MINUTE_MS;
// Activity is recorded at most once a minute, so reads do not each become a write.
const LAST_SEEN_RESOLUTION_MS = MINUTE_MS;

// On MongoDB, Prisma's `{ revokedAt: null }` matches only a stored null, not a
// field that was never written, and new sessions never write it. Both are "not revoked".
const NOT_REVOKED = [{ revokedAt: { isSet: false } }, { revokedAt: null }];

const SESSION_FIELDS = {
  id: true,
  userId: true,
  activeOrgId: true,
  twoFactorVerifiedAt: true,
  enrolmentStartedAt: true,
  lastSeenAt: true,
  expiresAt: true,
  revokedAt: true,
  supportAccessRequestId: true,
  platformStaffId: true,
} as const;

export interface StoredSession {
  id: string;
  userId: string;
  activeOrgId: string;
  twoFactorVerifiedAt: Date | null;
  enrolmentStartedAt: Date | null;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  /** Set only on a support session. */
  supportAccessRequestId?: string | null;
  /** Set only on a support session: the member of our staff who opened it. */
  platformStaffId?: string | null;
}

/**
 * Whether a session can still be used, ignoring two-factor state.
 *
 * @returns false when it is revoked, past its expiry, or idle too long
 */
export function sessionIsUsable(session: StoredSession, now: Date): boolean {
  if (session.revokedAt) return false;
  if (session.expiresAt.getTime() <= now.getTime()) return false;
  return now.getTime() - session.lastSeenAt.getTime() < STAFF_IDLE_TIMEOUT_MS;
}

/**
 * The idle timeout an organisation's setting gives: the shorter of the
 * default and the owner's choice. A value that is not an allowed choice
 * (unset, zero, longer than the default) gives the default.
 *
 * @param hours - `OrganisationProfile.staffIdleTimeoutHours`, as stored
 * @returns Milliseconds, never more than STAFF_IDLE_TIMEOUT_MS
 */
export function idleTimeoutMsFor(hours: number | null | undefined): number {
  if (!isStaffIdleTimeoutHours(hours)) return STAFF_IDLE_TIMEOUT_MS;
  return Math.min(STAFF_IDLE_TIMEOUT_MS, hours * HOUR_MS);
}

/**
 * Reads the organisation's idle timeout through the tenant client, inside
 * that organisation. A missing profile or setting means the default.
 */
async function organisationIdleTimeoutMs(
  db: Database,
  orgId: string,
  userId: string,
  requestId: string,
): Promise<number> {
  const profile = await runInOrganisation(orgId, userId, requestId, () =>
    db.tenant.organisationProfile.findFirst({ select: { staffIdleTimeoutHours: true } }),
  );
  return idleTimeoutMsFor(profile?.staffIdleTimeoutHours);
}

/** Whether the session has been idle for less than the organisation's timeout. */
function withinIdleTimeout(session: StoredSession, now: Date, timeoutMs: number): boolean {
  return now.getTime() - session.lastSeenAt.getTime() < timeoutMs;
}

/**
 * Finds the session for a token, if it can still be used.
 *
 * @param globalDb - The global client
 * @param token - The token from the cookie
 * @param now - The current time
 * @returns The session, or null when the token is unknown, revoked, expired or idle
 */
export async function findUsableSession(
  globalDb: GlobalDb,
  token: string | undefined,
  now: Date,
): Promise<StoredSession | null> {
  const session = await findStoredSession(globalDb, token);
  return session && sessionIsUsable(session, now) ? session : null;
}

/** The session a token names, usable or not. */
async function findStoredSession(
  globalDb: GlobalDb,
  token: string | undefined,
): Promise<StoredSession | null> {
  if (!token) return null;
  return globalDb.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: SESSION_FIELDS,
  });
}

/**
 * Starts a session after a correct password. It cannot reach any data until
 * two-factor is verified, and it expires in minutes.
 *
 * @returns The token for the cookie and its expiry. Only the token's hash is stored
 */
export async function startPendingSession(
  globalDb: GlobalDb,
  owner: { userId: string; activeOrgId: string },
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createToken();
  const expiresAt = new Date(now.getTime() + PENDING_SESSION_LIFETIME_MS);
  await globalDb.session.create({
    data: { ...owner, tokenHash: hashToken(token), lastSeenAt: now, expiresAt },
    select: { id: true },
  });
  return { token, expiresAt };
}

/**
 * Marks two-factor as done and replaces the token, so a token seen before
 * two-factor (on a shared screen, in a proxy log) is worth nothing after it.
 *
 * @returns The new token for the cookie and the session's new expiry
 */
export async function completeTwoFactor(
  globalDb: GlobalDb,
  sessionId: string,
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createToken();
  const expiresAt = new Date(now.getTime() + STAFF_ABSOLUTE_LIFETIME_MS);
  await globalDb.session.update({
    where: { id: sessionId },
    data: { tokenHash: hashToken(token), twoFactorVerifiedAt: now, lastSeenAt: now, expiresAt },
    select: { id: true },
  });
  return { token, expiresAt };
}

/**
 * Ends every session of a person in one organisation. Used on deactivation and role change.
 *
 * @returns How many sessions were ended
 */
export async function revokeSessionsInOrganisation(
  globalDb: GlobalDb,
  userId: string,
  orgId: string,
  now: Date,
): Promise<number> {
  const result = await globalDb.session.updateMany({
    where: { userId, activeOrgId: orgId, OR: NOT_REVOKED },
    data: { revokedAt: now },
  });
  return result.count;
}

/** Records activity at most once a minute, so reads do not each become a write. */
async function touchSession(globalDb: GlobalDb, session: StoredSession, now: Date): Promise<void> {
  if (now.getTime() - session.lastSeenAt.getTime() <= LAST_SEEN_RESOLUTION_MS) return;
  await globalDb.session.update({
    where: { id: session.id },
    data: { lastSeenAt: now },
    select: { id: true },
  });
}

/**
 * Whether a support access request lets its session read right now: approved,
 * not ended, not past its end, and asked for by the member of our staff who
 * opened the session.
 */
function supportRequestIsOpen(
  request: { status: string; accessEndsAt: Date | null; requestedByStaffId: string } | null,
  platformStaffId: string,
  now: Date,
): request is { status: 'approved'; accessEndsAt: Date; requestedByStaffId: string } {
  if (request?.status !== 'approved') return false;
  if (!request.accessEndsAt || request.accessEndsAt.getTime() <= now.getTime()) return false;
  return request.requestedByStaffId === platformStaffId;
}

/**
 * Resolves a support session. The request is read inside the session's
 * organisation through the tenant client, so a request of another
 * organisation is never found. The request, the organisation and our staff
 * member are all read on every request, so ending or denying the request,
 * removing the staff member or the end of the approved time takes effect on
 * the next request.
 */
async function resolveSupportSession(
  db: Database,
  session: StoredSession & { supportAccessRequestId: string },
  requestId: string,
  now: Date,
): Promise<SupportSessionActor | null> {
  const platformStaffId = session.platformStaffId;
  if (!platformStaffId) return null;
  const [request, organisation, staff, idleTimeoutMs] = await Promise.all([
    runInOrganisation(session.activeOrgId, PLATFORM_SUPPORT_ACTOR_ID, requestId, () =>
      db.tenant.supportAccessRequest.findUnique({
        where: { id: session.supportAccessRequestId },
        select: { status: true, accessEndsAt: true, requestedByStaffId: true },
      }),
    ),
    db.global.organisation.findUnique({
      where: { id: session.activeOrgId },
      select: { status: true },
    }),
    db.admin.platformStaff.findUnique({ where: { id: platformStaffId }, select: { status: true } }),
    organisationIdleTimeoutMs(db, session.activeOrgId, PLATFORM_SUPPORT_ACTOR_ID, requestId),
  ]);
  if (!supportRequestIsOpen(request, platformStaffId, now)) return null;
  if (staff?.status !== 'active' || !organisation) return null;
  if (!withinIdleTimeout(session, now, idleTimeoutMs)) return null;

  await touchSession(db.global, session, now);
  return {
    kind: 'support',
    userId: PLATFORM_SUPPORT_ACTOR_ID,
    orgId: session.activeOrgId,
    role: SUPPORT_SESSION_ROLE,
    branchIds: [],
    organisationStatus: organisation.status,
    supportAccessRequestId: session.supportAccessRequestId,
    accessEndsAt: request.accessEndsAt,
  };
}

/**
 * Builds the resolver the route pipeline calls on every tenant request. A
 * request acts as someone only when the session is live, two-factor is done,
 * and the membership in the session's organisation is active right now, so a
 * deactivation or role change takes effect on the next request. The
 * organisation's status is read on every request too, so a suspension or a
 * restore also takes effect on the next request. So is the owner's idle
 * timeout (shorter than the default, never longer), so shortening it signs out
 * sessions already idle for longer on their next request and ends no other.
 * A support session resolves
 * to Admissions OS support instead (resolveSupportSession). One that no longer
 * works is refused with `support_session_ended` rather than treated as no session.
 *
 * @param db - Both database clients
 * @param clock - The current time
 * @param secureCookies - Whether the cookie is Secure and __Host- named, from usesSecureCookies
 * @throws AppError support_session_ended when the cookie names a support session that has ended
 */
export function createSessionResolver(
  db: Database,
  clock: Clock,
  secureCookies: boolean,
): SessionResolver {
  return async (request) => {
    const now = clock();
    const token = readSessionToken(request, secureCookies);
    const session = await findStoredSession(db.global, token);
    if (!session?.twoFactorVerifiedAt) return null;
    const supportAccessRequestId = session.supportAccessRequestId;
    if (supportAccessRequestId) {
      const support = sessionIsUsable(session, now)
        ? await resolveSupportSession(db, { ...session, supportAccessRequestId }, request.id, now)
        : null;
      // Only the browser holding this cookie is told, and it already knows it held a
      // support session: the staff app sends it back to the support sign-in.
      if (!support) throw new AppError('support_session_ended', SUPPORT_SESSION_ENDED_MESSAGE);
      return support;
    }
    if (!sessionIsUsable(session, now)) return null;

    // Membership is a tenant model with no relation to Organisation, so the
    // status is a second read. Both run at once to keep the request short.
    const [membership, organisation, idleTimeoutMs] = await Promise.all([
      findActiveMembership(db, session.activeOrgId, session.userId, request.id),
      db.global.organisation.findUnique({
        where: { id: session.activeOrgId },
        select: { status: true },
      }),
      organisationIdleTimeoutMs(db, session.activeOrgId, session.userId, request.id),
    ]);
    if (!membership || !organisation) return null;
    // The default timeout was applied above, before any organisation was known.
    // The owner's shorter one applies here; it never lengthens a session.
    if (!withinIdleTimeout(session, now, idleTimeoutMs)) return null;

    await touchSession(db.global, session, now);
    return {
      kind: 'member',
      userId: session.userId,
      orgId: session.activeOrgId,
      role: membership.role,
      branchIds: membership.branchIds,
      organisationStatus: organisation.status,
    };
  };
}
