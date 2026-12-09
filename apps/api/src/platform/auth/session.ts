import type { OrganisationStatus } from '@aos/shared';
import type { FastifyRequest } from 'fastify';
import type { Actor } from '../context';
import type { Database, GlobalDb } from '../db/database';
import { findActiveMembership } from './organisation-scope';
import { readSessionToken } from './session-cookie';
import { createToken, hashToken } from './tokens';

/**
 * A signed-in member of staff, with the status of the organisation they act
 * in. The route pipeline refuses changes when it is `suspended`.
 */
export interface StaffSessionActor extends Actor {
  organisationStatus: OrganisationStatus;
}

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
  if (!token) return null;
  const session = await globalDb.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: SESSION_FIELDS,
  });
  return session && sessionIsUsable(session, now) ? session : null;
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

/**
 * Builds the resolver the route pipeline calls on every tenant request. A
 * request acts as someone only when the session is live, two-factor is done,
 * and the membership in the session's organisation is active right now, so a
 * deactivation or role change takes effect on the next request. The
 * organisation's status is read on every request too, so a suspension or a
 * restore also takes effect on the next request.
 *
 * @param db - Both database clients
 * @param clock - The current time
 * @param secureCookies - Whether the cookie is Secure and __Host- named, from usesSecureCookies
 */
export function createSessionResolver(
  db: Database,
  clock: Clock,
  secureCookies: boolean,
): SessionResolver {
  return async (request) => {
    const now = clock();
    const token = readSessionToken(request, secureCookies);
    const session = await findUsableSession(db.global, token, now);
    if (!session?.twoFactorVerifiedAt) return null;

    // Membership is a tenant model with no relation to Organisation, so the
    // status is a second read. Both run at once to keep the request short.
    const [membership, organisation] = await Promise.all([
      findActiveMembership(db, session.activeOrgId, session.userId, request.id),
      db.global.organisation.findUnique({
        where: { id: session.activeOrgId },
        select: { status: true },
      }),
    ]);
    if (!membership || !organisation) return null;

    if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS) {
      await db.global.session.update({
        where: { id: session.id },
        data: { lastSeenAt: now },
        select: { id: true },
      });
    }
    return {
      userId: session.userId,
      orgId: session.activeOrgId,
      role: membership.role,
      branchIds: membership.branchIds,
      organisationStatus: organisation.status,
    };
  };
}
