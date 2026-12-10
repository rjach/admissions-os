import {
  supportAccessState,
  type PageQuery,
  type SupportAccessStatus,
  type SupportRequest,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef } from '../members';

/**
 * Support access as the organisation's owner decides it (docs/12-platform-admin.md,
 * "Support sessions"). Admissions OS support asks from the admin portal; the
 * owner approves, denies, or ends approved access early. Approval starts the
 * clock: access ends `durationMinutes` after it at the latest. The owner never
 * sees which of our staff asked.
 */

const MINUTE_MS = 60_000;
const NOT_WAITING = 'This request has already been decided';
const NOT_ACTIVE = 'This access is not active';

const REQUEST_FIELDS = {
  id: true,
  reason: true,
  durationMinutes: true,
  requestedAt: true,
  status: true,
  decidedByMemberId: true,
  decidedAt: true,
  accessEndsAt: true,
  endedAt: true,
  endedBy: true,
} as const;

const toIso = (date: Date | null): string | null => (date ? date.toISOString() : null);

/**
 * One page of the organisation's support requests, newest first, with the
 * state each is in now and the owner who decided.
 *
 * @param db - The tenant client
 * @param query - Cursor and limit
 * @param now - Decides whether approved access has run out
 */
export async function listSupportRequests(
  db: TenantTransaction,
  query: PageQuery,
  now: Date,
): Promise<{ items: SupportRequest[]; nextCursor: string | null }> {
  const rows = await db.supportAccessRequest.findMany({
    where: query.cursor ? { id: { lt: query.cursor } } : {},
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: REQUEST_FIELDS,
  });
  const page = rows.slice(0, query.limit);
  const names = await loadMemberNames(
    db,
    page.map((row) => row.decidedByMemberId),
  );
  return {
    items: page.map((row) => ({
      id: row.id,
      reason: row.reason,
      durationMinutes: row.durationMinutes,
      requestedAt: row.requestedAt.toISOString(),
      state: supportAccessState(row, now),
      decidedBy: memberRef(names, row.decidedByMemberId),
      decidedAt: toIso(row.decidedAt),
      accessEndsAt: toIso(row.accessEndsAt),
      endedAt: toIso(row.endedAt),
      endedBy: row.endedBy,
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * How many requests wait for the owner's decision. Read on the owner's
 * session only, through the tenant client, so another organisation's
 * requests are never counted. Uses the `orgId, status, id` index.
 *
 * @param db - The tenant client
 * @returns The number of requests still `requested`
 */
export function countWaitingSupportRequests(db: TenantTransaction): Promise<number> {
  return db.supportAccessRequest.count({ where: { status: 'requested' } });
}

interface StoredRequest {
  id: string;
  status: SupportAccessStatus;
  durationMinutes: number;
  accessEndsAt: Date | null;
}

/** Loads a request through the tenant client: one of another organisation is not found. */
async function loadRequest(db: TenantTransaction, requestId: string): Promise<StoredRequest> {
  const request = await db.supportAccessRequest.findUnique({
    where: { id: requestId },
    select: { id: true, status: true, durationMinutes: true, accessEndsAt: true },
  });
  if (!request) throw notFound('Support request', { requestId });
  return request;
}

export interface SupportDecision {
  requestId: string;
  memberId: string;
  now: Date;
}

/**
 * Approves a waiting request. Access runs from now for the length asked.
 *
 * @throws AppError not_found; conflict when it is no longer waiting
 */
export async function approveSupportRequest(
  db: TenantTransaction,
  decision: SupportDecision,
): Promise<{ requestId: string }> {
  const request = await loadRequest(db, decision.requestId);
  const accessEndsAt = new Date(decision.now.getTime() + request.durationMinutes * MINUTE_MS);
  return decideWaitingRequest(db, request, {
    status: 'approved',
    decidedByMemberId: decision.memberId,
    decidedAt: decision.now,
    accessEndsAt,
  });
}

/**
 * Denies a waiting request. Nothing opens.
 *
 * @throws AppError not_found; conflict when it is no longer waiting
 */
export async function denySupportRequest(
  db: TenantTransaction,
  decision: SupportDecision,
): Promise<{ requestId: string }> {
  const request = await loadRequest(db, decision.requestId);
  return decideWaitingRequest(db, request, {
    status: 'denied',
    decidedByMemberId: decision.memberId,
    decidedAt: decision.now,
  });
}

async function decideWaitingRequest(
  db: TenantTransaction,
  request: StoredRequest,
  data: {
    status: 'approved' | 'denied';
    decidedByMemberId: string;
    decidedAt: Date;
    accessEndsAt?: Date;
  },
): Promise<{ requestId: string }> {
  if (request.status !== 'requested') {
    throw new AppError('conflict', NOT_WAITING, { logContext: { requestId: request.id } });
  }
  // Conditional, so support withdrawing it a moment earlier is never overwritten.
  const decided = await db.supportAccessRequest.updateMany({
    where: { id: request.id, status: 'requested' },
    data,
  });
  if (decided.count !== 1) {
    throw new AppError('conflict', NOT_WAITING, { logContext: { requestId: request.id } });
  }
  return { requestId: request.id };
}

/**
 * Ends approved access before it runs out. Every support session under it ends now.
 *
 * @param revokeSessions - From platform/auth: ends the request's sessions
 * @throws AppError not_found; conflict when it is not active
 */
export async function endSupportRequest(
  db: TenantTransaction,
  revokeSessions: (requestId: string) => Promise<number>,
  decision: Omit<SupportDecision, 'memberId'>,
): Promise<{ requestId: string }> {
  const request = await loadRequest(db, decision.requestId);
  if (supportAccessState(request, decision.now) !== 'active') {
    throw new AppError('conflict', NOT_ACTIVE, { logContext: { requestId: request.id } });
  }
  const ended = await db.supportAccessRequest.updateMany({
    where: { id: request.id, status: 'approved', accessEndsAt: { gt: decision.now } },
    data: { status: 'ended', endedAt: decision.now, endedBy: 'member' },
  });
  if (ended.count !== 1) {
    throw new AppError('conflict', NOT_ACTIVE, { logContext: { requestId: request.id } });
  }
  await revokeSessions(request.id);
  return { requestId: request.id };
}
