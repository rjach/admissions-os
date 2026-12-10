import { randomInt } from 'node:crypto';
import {
  MEMBER_SESSION_ACTIVE_MESSAGE,
  SUPPORT_CODE_ALPHABET,
  SUPPORT_CODE_GROUP_LENGTH,
  SUPPORT_CODE_GROUPS,
  SUPPORT_HANDOFF_CODE_SECONDS,
} from '@aos/shared';
import { PLATFORM_SUPPORT_ACTOR_ID, recordSupportAudit } from '../audit/audit';
import type { Database, GlobalDb } from '../db/database';
import { AppError } from '../errors';
import { MAX_FAILED_ATTEMPTS } from './attempt-claim';
import { runInOrganisation } from './organisation-scope';
import { findUsableSession, type Clock } from './session';
import { createToken, hashToken, tokenHashesMatch } from './tokens';

/**
 * Support sessions in the staff app (docs/12-platform-admin.md, "Support
 * sessions"; docs/08-security-soc2.md).
 *
 * The person at Admissions OS who asked for access opens the session from the
 * admin portal, which already required their password and two-factor. The
 * portal shows a one-time code; they type it into the staff app, which starts
 * a staff session for that one organisation. No token travels in a URL.
 *
 * The code is 12 characters from a 31-character alphabet. The first four find
 * the handoff; the other eight are the secret, about 39 bits. A handoff lives
 * two minutes, takes one correct code once, and dies after five wrong ones.
 * Each attempt is claimed in the database before the code is checked, so
 * parallel guesses get no more than five checks. Only the code's hash is kept.
 *
 * The handoff is a pending row of the global `Session` model, so no new global
 * model is needed. Its own token is random and never leaves this file, so the
 * row cannot be used as a session until the code turns it into one.
 */

const SECOND_MS = 1000;
/** How long a handoff code works after the admin portal shows it. Shared with both apps. */
export const SUPPORT_HANDOFF_LIFETIME_MS = SUPPORT_HANDOFF_CODE_SECONDS * SECOND_MS;
/** Wrong codes a handoff takes before it stops working. Same limit as sign-in. */
export const MAX_HANDOFF_ATTEMPTS = MAX_FAILED_ATTEMPTS;
const SELECTOR_LENGTH = SUPPORT_CODE_GROUP_LENGTH;
const CODE_LENGTH = SUPPORT_CODE_GROUP_LENGTH * SUPPORT_CODE_GROUPS;
// Two live handoffs never share a selector. A clash is about one in a million per
// handoff in flight; three tries make a refusal practically impossible.
const SELECTOR_TRIES = 3;
const CODE_SEPARATOR = '-';

/** Tenant audit actions, written as Admissions OS support. Also admin audit actions. */
export const SUPPORT_SESSION_OPEN_ACTION = 'support.session_open';
export const SUPPORT_SESSION_SIGN_OUT_ACTION = 'support.session_sign_out';
const SUPPORT_REQUEST_RESOURCE = 'support_access_request';
const ORGANISATION_TARGET = 'organisation';

const WRONG_CODE = 'That code is not valid';
const ACCESS_NOT_OPEN = 'This support access is not approved, or has ended';
const wrongCode = () => new AppError('unauthenticated', WRONG_CODE);

const NOT_REVOKED = [{ revokedAt: { isSet: false } }, { revokedAt: null }];
const NOT_YET_USED = [{ twoFactorVerifiedAt: { isSet: false } }, { twoFactorVerifiedAt: null }];

/** A code shown to our staff member, as `ABCD-EFGH-JKMN`. */
function newCode(): string {
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    code += SUPPORT_CODE_ALPHABET.charAt(randomInt(SUPPORT_CODE_ALPHABET.length));
  }
  return code;
}

function formatCode(code: string): string {
  const groups: string[] = [];
  for (let start = 0; start < code.length; start += SUPPORT_CODE_GROUP_LENGTH) {
    groups.push(code.slice(start, start + SUPPORT_CODE_GROUP_LENGTH));
  }
  return groups.join(CODE_SEPARATOR);
}

/** The code as stored and compared: upper case, no separators. Input is already validated. */
export function normaliseSupportCode(typed: string): string {
  return typed.toUpperCase().replaceAll(CODE_SEPARATOR, '');
}

/** A handoff still waiting for its code. */
function liveHandoff(now: Date) {
  return [{ expiresAt: { gt: now } }, { OR: NOT_REVOKED }, { OR: NOT_YET_USED }];
}

export interface SupportHandoff {
  orgId: string;
  supportAccessRequestId: string;
  platformStaffId: string;
}

/**
 * Creates the one-time code for a support session. Any earlier code for the
 * same request stops working, so there is never more than one.
 *
 * The admin service checks first that the request is approved, not ended and
 * not past its end, and that the caller is the staff member who asked.
 *
 * @param globalDb - The global client
 * @param handoff - The organisation, the request and our staff member
 * @param now - The current time
 * @returns The code, formatted for reading, and when it stops working
 * @throws AppError unavailable in the practically impossible case of three selector clashes
 */
export async function issueSupportHandoff(
  globalDb: GlobalDb,
  handoff: SupportHandoff,
  now: Date,
): Promise<{ code: string; expiresAt: Date }> {
  await globalDb.session.updateMany({
    where: {
      AND: [{ supportAccessRequestId: handoff.supportAccessRequestId }, ...liveHandoff(now)],
    },
    data: { revokedAt: now },
  });
  const expiresAt = new Date(now.getTime() + SUPPORT_HANDOFF_LIFETIME_MS);
  for (let attempt = 0; attempt < SELECTOR_TRIES; attempt += 1) {
    const code = newCode();
    const selector = code.slice(0, SELECTOR_LENGTH);
    const clash = await globalDb.session.findFirst({
      where: { AND: [{ handoffSelector: selector }, ...liveHandoff(now)] },
      select: { id: true },
    });
    if (clash) continue;
    await globalDb.session.create({
      data: {
        userId: PLATFORM_SUPPORT_ACTOR_ID,
        activeOrgId: handoff.orgId,
        // Never given out: the row is only reachable through the code.
        tokenHash: hashToken(createToken()),
        lastSeenAt: now,
        expiresAt,
        supportAccessRequestId: handoff.supportAccessRequestId,
        platformStaffId: handoff.platformStaffId,
        handoffSelector: selector,
        handoffCodeHash: hashToken(code),
        handoffFailedCount: 0,
      },
      select: { id: true },
    });
    return { code: formatCode(code), expiresAt };
  }
  throw new AppError('unavailable', 'Could not create a code. Try again');
}

interface PendingHandoff {
  id: string;
  activeOrgId: string;
  supportAccessRequestId: string;
  platformStaffId: string;
  handoffCodeHash: string;
}

async function findPendingHandoff(
  globalDb: GlobalDb,
  selector: string,
  now: Date,
): Promise<PendingHandoff | null> {
  const row = await globalDb.session.findFirst({
    where: { AND: [{ handoffSelector: selector }, ...liveHandoff(now)] },
    select: {
      id: true,
      activeOrgId: true,
      supportAccessRequestId: true,
      platformStaffId: true,
      handoffCodeHash: true,
    },
  });
  if (!row?.supportAccessRequestId || !row.platformStaffId || !row.handoffCodeHash) return null;
  return {
    id: row.id,
    activeOrgId: row.activeOrgId,
    supportAccessRequestId: row.supportAccessRequestId,
    platformStaffId: row.platformStaffId,
    handoffCodeHash: row.handoffCodeHash,
  };
}

async function revokeHandoff(globalDb: GlobalDb, handoffId: string, now: Date): Promise<void> {
  await globalDb.session.updateMany({ where: { id: handoffId }, data: { revokedAt: now } });
}

/**
 * Claims one attempt on a handoff before its code is checked: one conditional
 * write, so parallel guesses cannot pass the limit. A handoff out of attempts
 * is ended for good.
 *
 * @returns false when there was no attempt left
 */
async function claimHandoffAttempt(
  globalDb: GlobalDb,
  handoffId: string,
  now: Date,
): Promise<boolean> {
  const claimed = await globalDb.session.updateMany({
    where: { id: handoffId, handoffFailedCount: { lt: MAX_HANDOFF_ATTEMPTS } },
    data: { handoffFailedCount: { increment: 1 } },
  });
  if (claimed.count === 1) return true;
  await revokeHandoff(globalDb, handoffId, now);
  return false;
}

/** The request behind a handoff, read through the tenant client in its organisation. */
async function loadOpenRequest(
  db: Database,
  handoff: PendingHandoff,
  requestId: string,
  now: Date,
): Promise<{ accessEndsAt: Date } | null> {
  const request = await runInOrganisation(
    handoff.activeOrgId,
    PLATFORM_SUPPORT_ACTOR_ID,
    requestId,
    () =>
      db.tenant.supportAccessRequest.findUnique({
        where: { id: handoff.supportAccessRequestId },
        select: { status: true, accessEndsAt: true, requestedByStaffId: true },
      }),
  );
  if (request?.status !== 'approved' || !request.accessEndsAt) return null;
  if (request.accessEndsAt.getTime() <= now.getTime()) return null;
  if (request.requestedByStaffId !== handoff.platformStaffId) return null;
  return { accessEndsAt: request.accessEndsAt };
}

/**
 * Writes a support session event to both logs: the organisation's, as
 * Admissions OS support, and the admin audit log, with our staff member.
 *
 * @param event - The organisation, the request, our staff member and the action
 */
export async function recordSupportSessionEvent(
  db: Database,
  event: SupportHandoff & { action: string },
  requestId: string,
): Promise<void> {
  await recordSupportAudit(
    db,
    {
      orgId: event.orgId,
      resourceType: SUPPORT_REQUEST_RESOURCE,
      resourceId: event.supportAccessRequestId,
    },
    event.action,
    requestId,
  );
  // Against the organisation, like every admin event about one tenant, so it shows in that
  // tenant's admin history. The tenant's copy names the request; both share the request ID.
  await db.admin.platformAuditEvent.create({
    data: {
      staffId: event.platformStaffId,
      action: event.action,
      targetType: ORGANISATION_TARGET,
      targetId: event.orgId,
      requestId,
    },
    select: { id: true },
  });
}

/**
 * Refuses to start a support session over a member's signed-in session in the
 * same browser. The cookie would be replaced: the member would be signed out
 * without asking, and our staff member would read the organisation in a
 * browser that is someone's own account. Checked before the code, so the
 * code is not spent and works once they have signed out. A pending sign-in or
 * an earlier support session is replaced as before.
 *
 * @throws AppError member_session_active
 */
async function assertNoMemberSignedIn(
  globalDb: GlobalDb,
  currentToken: string | undefined,
  now: Date,
): Promise<void> {
  const current = await findUsableSession(globalDb, currentToken, now);
  if (!current?.twoFactorVerifiedAt || current.supportAccessRequestId) return;
  throw new AppError('member_session_active', MEMBER_SESSION_ACTIVE_MESSAGE, {
    logContext: { sessionId: current.id },
  });
}

export interface StartedSupportSession {
  token: string;
  accessEndsAt: Date;
}

/**
 * Turns a correct handoff code into a staff session for the request's
 * organisation. The session ends at `accessEndsAt` at the latest, and the
 * staff idle timeout applies as for any session. The resolver checks the
 * request again on every request.
 *
 * @param db - The database
 * @param typedCode - The code as typed, already validated by SupportCodeSchema
 * @param context - The time and the request ID
 * @returns The token for the session cookie and when access ends
 * @throws AppError member_session_active when the browser already holds a
 *   member's signed-in session, before the code is tried; unauthenticated for
 *   any wrong, used, expired or exhausted code; conflict when the code is
 *   right but the access is no longer open
 */
export async function startSupportSession(
  db: Database,
  typedCode: string,
  context: { now: Date; requestId: string; currentToken?: string | undefined },
): Promise<StartedSupportSession> {
  const { now, requestId } = context;
  await assertNoMemberSignedIn(db.global, context.currentToken, now);
  const code = normaliseSupportCode(typedCode);
  const handoff = await findPendingHandoff(db.global, code.slice(0, SELECTOR_LENGTH), now);
  if (!handoff) throw wrongCode();
  if (!(await claimHandoffAttempt(db.global, handoff.id, now))) throw wrongCode();
  if (!tokenHashesMatch(handoff.handoffCodeHash, hashToken(code))) throw wrongCode();

  const request = await loadOpenRequest(db, handoff, requestId, now);
  if (!request) {
    await revokeHandoff(db.global, handoff.id, now);
    throw new AppError('conflict', ACCESS_NOT_OPEN);
  }

  const token = createToken();
  // Single use: the code's hash is part of the condition and is cleared by the same write.
  const started = await db.global.session.updateMany({
    where: {
      AND: [{ id: handoff.id, handoffCodeHash: handoff.handoffCodeHash }, ...liveHandoff(now)],
    },
    data: {
      tokenHash: hashToken(token),
      twoFactorVerifiedAt: now,
      lastSeenAt: now,
      expiresAt: request.accessEndsAt,
      handoffCodeHash: null,
      handoffSelector: null,
    },
  });
  if (started.count !== 1) throw wrongCode();

  await recordSupportSessionEvent(
    db,
    {
      orgId: handoff.activeOrgId,
      supportAccessRequestId: handoff.supportAccessRequestId,
      platformStaffId: handoff.platformStaffId,
      action: SUPPORT_SESSION_OPEN_ACTION,
    },
    requestId,
  );
  return { token, accessEndsAt: request.accessEndsAt };
}

/**
 * Ends every session and pending code of one support access request. Called
 * when the owner or our staff end access early; the resolver would refuse
 * them on the next request anyway, this also removes the rows' power.
 *
 * @returns How many sessions were ended
 */
export async function revokeSupportSessions(
  globalDb: GlobalDb,
  supportAccessRequestId: string,
  now: Date,
): Promise<number> {
  const result = await globalDb.session.updateMany({
    where: { supportAccessRequestId, OR: NOT_REVOKED },
    data: { revokedAt: now },
  });
  return result.count;
}

/**
 * Support session operations for the route layer. Routes get these functions,
 * never the global client.
 *
 * @param dependencies - The database and the clock
 */
export function createSupportSessions(dependencies: { db: Database; clock: Clock }) {
  const { db, clock } = dependencies;
  return {
    issueHandoff: (handoff: SupportHandoff) => issueSupportHandoff(db.global, handoff, clock()),
    start: (code: string, requestId: string, currentToken?: string) =>
      startSupportSession(db, code, { now: clock(), requestId, currentToken }),
    revokeForRequest: (supportAccessRequestId: string) =>
      revokeSupportSessions(db.global, supportAccessRequestId, clock()),
  };
}

export type SupportSessions = ReturnType<typeof createSupportSessions>;
