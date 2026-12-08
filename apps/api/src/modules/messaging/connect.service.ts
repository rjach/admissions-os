import type {
  CompleteWhatsAppConnectBody,
  DisconnectWhatsAppBody,
  StartWhatsAppConnectBody,
  WhatsAppConnectStatus,
  WhatsAppSettings,
} from '@aos/shared';
import { createToken, hashToken, tokenHashesMatch } from '../../platform/auth/tokens';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob } from '../../platform/jobs';
import { loadMemberNames, memberRef } from '../members';
import { assertUsableBranch } from '../organisation';
import { WHATSAPP_CONNECT_JOB } from './messaging-job-kinds';
import type { WhatsAppSetup } from './whatsapp-setup';
import { sealConnectCode } from './whatsapp-token';

/**
 * Connecting the consultancy's WhatsApp number (`/settings/whatsapp`; docs/08,
 * W7-W10). Start issues a single-use state bound to the person, their session
 * and the organisation; complete consumes it and queues the `whatsapp.connect`
 * job, which talks to Meta outside any request transaction.
 */

/** How long the owner has to finish Meta's dialog. */
export const CONNECT_STATE_LIFETIME_MS = 10 * 60 * 1000;
/** More numbers than one consultancy connects; a bound on the settings list, not a rule. */
const MAX_NUMBERS_LISTED = 50;
const SESSION_BINDING_LABEL = 'aos/whatsapp-connect/session:';
const UNAVAILABLE = 'WhatsApp is not set up on this server yet';
const NOT_USABLE = 'This connection request has expired or was already used. Press Connect again';

type OnSetup = Exclude<WhatsAppSetup, { mode: 'off' }>;

/**
 * @throws AppError unavailable when WhatsApp is off on this server
 */
export function requireSetup(setup: WhatsAppSetup): OnSetup {
  if (setup.mode === 'off') throw new AppError('unavailable', UNAVAILABLE);
  return setup;
}

/**
 * Ties the state to the browser session that asked for it, without storing
 * anything that could find the session: a hash of a label and the cookie, not
 * the session's own stored hash.
 *
 * @param sessionToken - The session cookie as the browser sent it
 */
export function sessionBindingOf(sessionToken: string | undefined): string {
  return hashToken(`${SESSION_BINDING_LABEL}${sessionToken ?? ''}`);
}

/**
 * Issues a state and returns Meta's dialog URL for it.
 *
 * @param db - The tenant client in the route's transaction
 * @param actor - The owner
 * @param request - The office, the acting member, the session cookie and the time
 * @returns The attempt, the dialog URL and when the state expires
 * @throws AppError unavailable when WhatsApp is off; not_found for an office the owner cannot use
 */
export async function startWhatsAppConnect(
  db: TenantTransaction,
  actor: Actor,
  setup: WhatsAppSetup,
  request: {
    body: StartWhatsAppConnectBody;
    actorMemberId: string;
    sessionToken: string | undefined;
    now: Date;
  },
): Promise<{ attemptId: string; dialogUrl: string; expiresAt: string }> {
  const on = requireSetup(setup);
  await assertUsableBranch(db, actor, request.body.branchId);
  const state = createToken();
  const expiresAt = new Date(request.now.getTime() + CONNECT_STATE_LIFETIME_MS);
  const attempt = await db.whatsAppConnectAttempt.create({
    data: {
      orgId: actor.orgId,
      stateHash: hashToken(state),
      sessionBinding: sessionBindingOf(request.sessionToken),
      userId: actor.userId,
      startedByMemberId: request.actorMemberId,
      branchId: request.body.branchId,
      status: 'started',
      expiresAt,
    },
    select: { id: true },
  });
  return {
    attemptId: attempt.id,
    dialogUrl: on.gateway.dialogUrl({ state, redirectUri: on.redirectUri }),
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Consumes the state and queues the code exchange. The state must be this
 * organisation's, issued to this person in this session, unused and in time.
 *
 * @returns The attempt, now `queued`
 * @throws AppError unavailable when WhatsApp is off; not_found for a state that is not
 *   this person's in this session and organisation; conflict when used or expired
 */
export async function completeWhatsAppConnect(
  db: TenantTransaction,
  actor: Actor,
  setup: WhatsAppSetup,
  request: {
    body: CompleteWhatsAppConnectBody;
    sessionToken: string | undefined;
    requestId: string;
    now: Date;
  },
): Promise<{ attemptId: string; status: WhatsAppConnectStatus }> {
  const on = requireSetup(setup);
  const attempt = await db.whatsAppConnectAttempt.findUnique({
    where: { orgId_stateHash: { orgId: actor.orgId, stateHash: hashToken(request.body.state) } },
    select: { id: true, userId: true, sessionBinding: true, status: true, expiresAt: true },
  });
  const ownedHere =
    attempt !== null &&
    attempt.userId === actor.userId &&
    tokenHashesMatch(attempt.sessionBinding, sessionBindingOf(request.sessionToken));
  if (!attempt || !ownedHere) throw notFound('Connection request');
  if (attempt.status !== 'started' || attempt.expiresAt <= request.now) {
    throw new AppError('conflict', NOT_USABLE, { logContext: { attemptId: attempt.id } });
  }
  // The conditional write is what makes the state single use: a second complete finds
  // the attempt no longer `started` (or conflicts with this transaction) and changes nothing.
  const consumed = await db.whatsAppConnectAttempt.updateMany({
    where: { id: attempt.id, status: 'started' },
    data: {
      status: 'queued',
      usedAt: request.now,
      codeSealed: sealConnectCode(on.tokenKey, request.body.code, actor.orgId),
    },
  });
  if (consumed.count !== 1) {
    throw new AppError('conflict', NOT_USABLE, { logContext: { attemptId: attempt.id } });
  }
  await enqueueJob(
    db,
    { orgId: actor.orgId, userId: actor.userId, requestId: request.requestId },
    WHATSAPP_CONNECT_JOB,
    { attemptId: attempt.id },
    request.now,
  );
  return { attemptId: attempt.id, status: 'queued' };
}

/**
 * The connected numbers and the latest attempt. Never a token or a code.
 */
export async function readWhatsAppSettings(
  db: TenantTransaction,
  setup: WhatsAppSetup,
): Promise<WhatsAppSettings> {
  const numbers = await db.channelAccount.findMany({
    orderBy: { id: 'asc' },
    take: MAX_NUMBERS_LISTED,
    select: {
      id: true,
      displayNumber: true,
      verifiedName: true,
      branchId: true,
      status: true,
      connectedAt: true,
      connectedByMemberId: true,
      disconnectedAt: true,
    },
  });
  const latest = await db.whatsAppConnectAttempt.findFirst({
    orderBy: { id: 'desc' },
    select: { id: true, status: true, errorCode: true, connectedCount: true, createdAt: true },
  });
  const names = await loadMemberNames(
    db,
    numbers.map((number) => number.connectedByMemberId),
  );
  return {
    available: setup.mode !== 'off',
    numbers: numbers.map((number) => ({
      id: number.id,
      displayNumber: number.displayNumber,
      verifiedName: number.verifiedName,
      branchId: number.branchId,
      status: number.status,
      connectedAt: number.connectedAt.toISOString(),
      connectedBy: memberRef(names, number.connectedByMemberId),
      disconnectedAt: number.disconnectedAt?.toISOString() ?? null,
    })),
    latestAttempt: latest
      ? {
          id: latest.id,
          status: latest.status,
          errorCode: latest.errorCode,
          connectedCount: latest.connectedCount,
          createdAt: latest.createdAt.toISOString(),
        }
      : null,
  };
}

/**
 * Disconnects a number: clears its token and stops accepting its events. It
 * does not unsubscribe our app at Meta; the owner removes the app in Meta
 * Business settings (docs/08, open risks).
 *
 * @throws AppError not_found for a number not in this organisation; conflict when already disconnected
 */
export async function disconnectWhatsApp(
  db: TenantTransaction,
  request: { body: DisconnectWhatsAppBody; actorMemberId: string; now: Date },
): Promise<{ channelAccountId: string }> {
  const account = await db.channelAccount.findUnique({
    where: { id: request.body.channelAccountId },
    select: { id: true, status: true },
  });
  if (!account)
    throw notFound('WhatsApp number', { channelAccountId: request.body.channelAccountId });
  const changed = await db.channelAccount.updateMany({
    where: { id: account.id, status: 'connected' },
    data: {
      status: 'disconnected',
      tokenSealed: { unset: true },
      disconnectedAt: request.now,
      disconnectedByMemberId: request.actorMemberId,
    },
  });
  if (changed.count !== 1) {
    throw new AppError('conflict', 'This number is already disconnected', {
      logContext: { channelAccountId: account.id },
    });
  }
  return { channelAccountId: account.id };
}
