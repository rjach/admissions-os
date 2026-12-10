import {
  SUPPORT_SIGN_IN_PATH,
  supportAccessState,
  type AdminSupportRequest,
  type PageQuery,
  type RequestSupportAccessBody,
  type SupportAccessStatus,
  type SupportHandoffCode,
} from '@aos/shared';
import type { SupportSessions } from '../../platform/auth/support-session';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError, notFound } from '../../platform/errors';

/**
 * Support access as our staff see it (docs/12-platform-admin.md, "Support
 * sessions"): ask an organisation for read-only access, see the answer, open
 * the session and end it early. The admin client reaches the request rows
 * only through the fields admin-client.ts lists; it can never approve.
 */

export interface SupportRequestChange {
  organisationId: string;
  requestId: string;
}

const ALREADY_OPEN = 'This organisation already has a support request waiting or in use';
const NOT_YOURS = 'Only the person who asked for this access can open it';
const NOT_ACTIVE = 'This access is not approved, or has ended';
const NOT_OPEN = 'This request has already been decided or has ended';

const REQUEST_FIELDS = {
  id: true,
  orgId: true,
  reason: true,
  durationMinutes: true,
  requestedByStaffId: true,
  requestedAt: true,
  status: true,
  decidedAt: true,
  accessEndsAt: true,
  endedAt: true,
  endedBy: true,
} as const;

const toIso = (date: Date | null): string | null => (date ? date.toISOString() : null);

/** Waiting for the owner, or approved and not yet run out. At most one per organisation. */
function openRequests(now: Date) {
  return [
    { status: 'requested' as const },
    { status: 'approved' as const, accessEndsAt: { gt: now } },
  ];
}

async function requireOrganisation(db: AdminTransaction, organisationId: string): Promise<void> {
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true },
  });
  if (!organisation) throw notFound('Organisation', { organisationId });
}

interface StoredRequest {
  id: string;
  status: SupportAccessStatus;
  accessEndsAt: Date | null;
  requestedByStaffId: string;
}

async function loadRequest(
  db: AdminTransaction,
  organisationId: string,
  requestId: string,
): Promise<StoredRequest> {
  const request = await db.supportAccessRequest.findFirst({
    where: { id: requestId, orgId: organisationId },
    select: { id: true, status: true, accessEndsAt: true, requestedByStaffId: true },
  });
  if (!request) throw notFound('Support request', { organisationId, requestId });
  return request;
}

/**
 * Asks an organisation for read-only access. Its owner sees the reason and
 * the length, and approves or denies.
 *
 * @param db - The admin client, inside the change's transaction
 * @param organisationId - The organisation
 * @param body - Reason (shown to the owner) and length in minutes, validated
 * @param context - The staff member asking and the time
 * @throws AppError not_found for an unknown organisation; conflict when it
 *   already has a request waiting or in use
 */
export async function requestSupportAccess(
  db: AdminTransaction,
  organisationId: string,
  body: RequestSupportAccessBody,
  context: { staffId: string; now: Date },
): Promise<SupportRequestChange> {
  await requireOrganisation(db, organisationId);
  const open = await db.supportAccessRequest.findFirst({
    where: { orgId: organisationId, OR: openRequests(context.now) },
    select: { id: true },
  });
  if (open) throw new AppError('conflict', ALREADY_OPEN, { logContext: { organisationId } });
  const created = await db.supportAccessRequest.create({
    data: {
      orgId: organisationId,
      reason: body.reason,
      durationMinutes: body.durationMinutes,
      requestedByStaffId: context.staffId,
      status: 'requested',
    },
    select: { id: true },
  });
  return { organisationId, requestId: created.id };
}

/**
 * One page of an organisation's support requests, newest first, with the
 * state each is in now.
 *
 * @throws AppError not_found for an unknown organisation
 */
export async function listSupportRequests(
  db: AdminTransaction,
  organisationId: string,
  query: PageQuery,
  now: Date,
): Promise<{ items: AdminSupportRequest[]; nextCursor: string | null }> {
  await requireOrganisation(db, organisationId);
  const rows = await db.supportAccessRequest.findMany({
    where: { orgId: organisationId, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: REQUEST_FIELDS,
  });
  const page = rows.slice(0, query.limit);
  return {
    items: page.map((row) => ({
      id: row.id,
      organisationId: row.orgId,
      reason: row.reason,
      durationMinutes: row.durationMinutes,
      requestedByStaffId: row.requestedByStaffId,
      requestedAt: row.requestedAt.toISOString(),
      state: supportAccessState(row, now),
      decidedAt: toIso(row.decidedAt),
      accessEndsAt: toIso(row.accessEndsAt),
      endedAt: toIso(row.endedAt),
      endedBy: row.endedBy,
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * The staff app's support sign-in page, as a full address for the admin
 * portal to show beside the code.
 *
 * @param webOrigin - The staff app's origin from configuration (WEB_ORIGIN), never from a request
 * @returns `<origin>/support/sign-in`
 */
export function supportSignInUrl(webOrigin: string): string {
  return new URL(SUPPORT_SIGN_IN_PATH, webOrigin).toString();
}

/**
 * Creates the one-time code that opens the session in the staff app. Only the
 * staff member who asked may open it, only while it is approved and not run out.
 *
 * @param issueHandoff - From platform/auth: stores the code's hash
 * @param change - The request, the staff member, the time and the staff app's configured origin
 * @returns The code, shown once, when it stops working, and where to type it
 * @throws AppError not_found; forbidden for another staff member; conflict when not active
 */
export async function openSupportSession(
  db: AdminTransaction,
  issueHandoff: SupportSessions['issueHandoff'],
  change: SupportRequestChange & { staffId: string; now: Date; webOrigin: string },
): Promise<SupportHandoffCode> {
  const request = await loadRequest(db, change.organisationId, change.requestId);
  const logContext = { organisationId: change.organisationId, requestId: request.id };
  if (request.requestedByStaffId !== change.staffId) {
    throw new AppError('forbidden', NOT_YOURS, { logContext });
  }
  if (supportAccessState(request, change.now) !== 'active') {
    throw new AppError('conflict', NOT_ACTIVE, { logContext });
  }
  const issued = await issueHandoff({
    orgId: change.organisationId,
    supportAccessRequestId: request.id,
    platformStaffId: change.staffId,
  });
  return {
    organisationId: change.organisationId,
    requestId: request.id,
    code: issued.code,
    expiresAt: issued.expiresAt.toISOString(),
    signInUrl: supportSignInUrl(change.webOrigin),
  };
}

/**
 * Ends access early from our side: withdraws a request still waiting, or ends
 * approved access that has not run out. Every session under it ends at once.
 *
 * @param revokeForRequest - From platform/auth: ends the request's sessions
 * @throws AppError not_found; conflict when it is denied, ended or run out
 */
export async function endSupportAccess(
  db: AdminTransaction,
  revokeForRequest: SupportSessions['revokeForRequest'],
  change: SupportRequestChange & { now: Date },
): Promise<SupportRequestChange> {
  const request = await loadRequest(db, change.organisationId, change.requestId);
  // Conditional on the request still being open, so a decision made a moment
  // earlier by the owner is never overwritten.
  const ended = await db.supportAccessRequest.updateMany({
    where: { id: request.id, orgId: change.organisationId, OR: openRequests(change.now) },
    data: { status: 'ended', endedAt: change.now, endedBy: 'support' },
  });
  if (ended.count !== 1) {
    throw new AppError('conflict', NOT_OPEN, {
      logContext: { organisationId: change.organisationId, requestId: request.id },
    });
  }
  await revokeForRequest(request.id);
  return { organisationId: change.organisationId, requestId: request.id };
}
