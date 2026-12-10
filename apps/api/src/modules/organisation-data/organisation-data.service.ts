import {
  canMoveOrganisationDataRequest,
  isOrganisationDataRequestOverdue,
  OPEN_ORGANISATION_DATA_REQUEST_STATUSES,
  ORGANISATION_DATA_REQUEST_DUE_DAYS,
  ORGANISATION_EXPORT_LINK_SECONDS,
  type OrganisationDataRequest,
  type OrganisationDataRequestKind,
  type OrganisationDataRequestStatus,
  type OrganisationExportLink,
  type PageQuery,
  type RequestOrganisationDeletionBody,
  type RequestOrganisationExportBody,
} from '@aos/shared';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import type { StaffSessionActor } from '../../platform/auth/session';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob, latestJobOn, latestJobsOn } from '../../platform/jobs';
import type { DocumentStorage } from '../../platform/storage/storage';
import { findActorMemberId, loadMemberNames, memberRef } from '../members';
import { assertIdCursor } from '../students';
import { ORGANISATION_EXPORT_JOB } from './organisation-data-job-kinds';

/**
 * The organisation's own data requests (docs/12-platform-admin.md, "Data
 * requests"): the full export, and the request to delete the organisation.
 * Owner only (the permission matrix). Neither deletes anything here: an
 * export file is deleted 7 days after it is ready by its own job, and a
 * deletion request is carried out by the retention service once it exists.
 */

const DAY_MS = 24 * 60 * 60_000;
const OPEN_STATUSES: OrganisationDataRequestStatus[] = [...OPEN_ORGANISATION_DATA_REQUEST_STATUSES];
const EXPORT_ALREADY_OPEN = 'An export is already being prepared. Wait for it to be ready.';
const DELETION_ALREADY_OPEN = 'A deletion request is already open.';
const EXPORT_NOT_READY = 'This export is not ready, or its 7 days have passed. Ask for a new one.';
const NOT_WITHDRAWABLE = 'Only an open deletion request can be withdrawn.';
const NAME_MISMATCH = 'Type the organisation’s name exactly as it is shown';
/** The code kept on an export whose job failed without saying why. */
const EXPORT_JOB_FAILED = 'export_failed';
/** Written beside `organisation.export_request` when the owner includes sealed values. */
export const SEALED_EXPORT_AUDIT_ACTION = 'organisation.export_sealed_values';

const REQUEST_FIELDS = {
  id: true,
  kind: true,
  status: true,
  requestedByMemberId: true,
  requestedAt: true,
  dueAt: true,
  exportBytes: true,
  exportReadyAt: true,
  exportExpiresAt: true,
  failureCode: true,
  withdrawnAt: true,
  includeSealedValues: true,
} as const;

interface RequestRow {
  id: string;
  kind: OrganisationDataRequestKind;
  status: OrganisationDataRequestStatus;
  requestedByMemberId: string;
  requestedAt: Date;
  dueAt: Date;
  exportBytes: number | null;
  exportReadyAt: Date | null;
  exportExpiresAt: Date | null;
  failureCode: string | null;
  withdrawnAt: Date | null;
  includeSealedValues: boolean | null;
}

/** The due date: 30 days from the request, our own commitment and not a legal figure. */
export function dueDateFrom(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + ORGANISATION_DATA_REQUEST_DUE_DAYS * DAY_MS);
}

function exportFileOf(row: RequestRow, now: Date): OrganisationDataRequest['exportFile'] {
  if (row.status !== 'ready' || row.exportBytes === null) return null;
  if (!row.exportReadyAt || !row.exportExpiresAt) return null;
  if (row.exportExpiresAt.getTime() <= now.getTime()) return null;
  return {
    bytes: row.exportBytes,
    readyAt: row.exportReadyAt.toISOString(),
    expiresAt: row.exportExpiresAt.toISOString(),
  };
}

/**
 * One page of the organisation's export and deletion requests, newest first.
 *
 * @param db - The tenant client
 * @param query - Cursor and limit
 * @param now - Decides overdue and whether an export can still be downloaded
 * @throws AppError invalid_input for a cursor that is not an ID
 */
export async function listOrganisationDataRequests(
  db: TenantTransaction,
  query: PageQuery,
  now: Date,
): Promise<{ items: OrganisationDataRequest[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows: RequestRow[] = await db.organisationDataRequest.findMany({
    where: query.cursor ? { id: { lt: query.cursor } } : {},
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: REQUEST_FIELDS,
  });
  const page = await withFailedExportJobs(db, rows.slice(0, query.limit));
  const names = await loadMemberNames(
    db,
    page.map((row) => row.requestedByMemberId),
  );
  return {
    items: page.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      requestedBy: memberRef(names, row.requestedByMemberId),
      requestedAt: row.requestedAt.toISOString(),
      dueAt: row.dueAt.toISOString(),
      overdue: isOrganisationDataRequestOverdue(row, now),
      exportFile: exportFileOf(row, now),
      includesSealedValues: row.includeSealedValues === true,
      failureCode: row.failureCode,
      withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

function isOpenExport(row: Pick<RequestRow, 'kind' | 'status'>): boolean {
  return row.kind === 'export' && OPEN_STATUSES.includes(row.status);
}

/**
 * Shows an open export whose job has failed as failed. The job records its own
 * failure on the request, but a worker that died on its last attempt cannot:
 * the runner then fails the job alone, and the request would read as in
 * progress for ever.
 */
async function withFailedExportJobs(
  db: TenantTransaction,
  rows: RequestRow[],
): Promise<RequestRow[]> {
  const openExports = rows.filter(isOpenExport).map((row) => row.id);
  const jobs = await latestJobsOn(db, ORGANISATION_EXPORT_JOB, openExports);
  return rows.map((row) => {
    const job = jobs.get(row.id);
    if (job?.status !== 'failed') return row;
    return { ...row, status: 'failed', failureCode: job.lastErrorCode ?? EXPORT_JOB_FAILED };
  });
}

/**
 * Records an open export as failed when its job has failed, so it no longer
 * blocks a new one. Audited as the system, as the job itself would have.
 *
 * @returns Whether the export was settled as failed
 */
async function settleFailedExport(
  db: TenantTransaction,
  orgId: string,
  requestId: string,
  httpRequestId: string,
): Promise<boolean> {
  const job = await latestJobOn(db, ORGANISATION_EXPORT_JOB, requestId);
  if (job?.status !== 'failed') return false;
  // Conditional, so an export that finished a moment earlier is never marked failed.
  const settled = await db.organisationDataRequest.updateMany({
    where: { id: requestId, kind: 'export', status: { in: OPEN_STATUSES } },
    data: { status: 'failed', failureCode: job.lastErrorCode ?? EXPORT_JOB_FAILED },
  });
  if (settled.count !== 1) return false;
  await recordAudit(db, systemAuditActor(orgId, null), httpRequestId, {
    action: 'organisation.export_failed',
    resourceType: 'organisation_data_request',
    resourceId: requestId,
  });
  return true;
}

async function assertNoOpenExport(
  db: TenantTransaction,
  orgId: string,
  httpRequestId: string,
): Promise<void> {
  const open = await db.organisationDataRequest.findFirst({
    where: { kind: 'export', status: { in: OPEN_STATUSES } },
    select: { id: true },
  });
  if (!open) return;
  if (await settleFailedExport(db, orgId, open.id, httpRequestId)) return;
  throw new AppError('conflict', EXPORT_ALREADY_OPEN, { logContext: { requestId: open.id } });
}

async function assertNoOpenRequest(
  db: TenantTransaction,
  kind: OrganisationDataRequestKind,
  message: string,
): Promise<void> {
  const open = await db.organisationDataRequest.findFirst({
    where: { kind, status: { in: OPEN_STATUSES } },
    select: { id: true },
  });
  if (open) throw new AppError('conflict', message, { logContext: { requestId: open.id } });
}

export interface DataRequestContext {
  now: Date;
  /** The HTTP request, written on the queued job. */
  httpRequestId: string;
}

/**
 * Checks the name the owner typed against the organisation's name.
 *
 * @throws AppError invalid_input at `path` when it does not match, never echoing it
 */
async function assertOrganisationNameConfirmed(
  directory: DirectoryDb,
  orgId: string,
  typed: string | undefined,
  path: string,
): Promise<void> {
  const organisation = await directory.organisation.findUnique({
    where: { id: orgId },
    select: { name: true },
  });
  if (!organisation) throw notFound('Organisation', { orgId });
  if (typed !== undefined && organisation.name.trim() === typed) return;
  throw new AppError('invalid_input', 'The request is not valid', {
    issues: [{ path, message: NAME_MISMATCH }],
  });
}

/**
 * Asks for the full export and queues the job that builds it, in the route's
 * transaction. One export at a time. Sealed values are included only when the
 * owner asks and types the organisation's name again; that request writes
 * its own audit event beside the route's, in the same transaction.
 *
 * @param db - The tenant client in the route's transaction
 * @param directory - For the organisation's name
 * @param actor - The owner
 * @param body - Whether to include sealed values, and the name typed to confirm
 * @throws AppError invalid_input when sealed values are asked for without the right name;
 *   conflict when an export is already being prepared (one whose job failed is recorded
 *   as failed instead, and does not block)
 */
export async function requestOrganisationExport(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: StaffSessionActor,
  body: RequestOrganisationExportBody,
  context: DataRequestContext,
): Promise<{ requestId: string }> {
  if (body.includeSealedValues) {
    await assertOrganisationNameConfirmed(
      directory,
      actor.orgId,
      body.confirmOrganisationName,
      'body.confirmOrganisationName',
    );
  }
  await assertNoOpenExport(db, actor.orgId, context.httpRequestId);
  const memberId = await findActorMemberId(db, actor);
  const created = await db.organisationDataRequest.create({
    data: {
      orgId: actor.orgId,
      kind: 'export',
      status: 'requested',
      requestedByMemberId: memberId,
      requestedAt: context.now,
      dueAt: dueDateFrom(context.now),
      includeSealedValues: body.includeSealedValues,
    },
    select: { id: true },
  });
  if (body.includeSealedValues) {
    await recordAudit(db, actor, context.httpRequestId, {
      action: SEALED_EXPORT_AUDIT_ACTION,
      resourceType: 'organisation_data_request',
      resourceId: created.id,
    });
  }
  await enqueueJob(
    db,
    { orgId: actor.orgId, userId: actor.userId, requestId: context.httpRequestId },
    ORGANISATION_EXPORT_JOB,
    { organisationDataRequestId: created.id },
    context.now,
  );
  return { requestId: created.id };
}

async function loadRequest(db: TenantTransaction, requestId: string) {
  const request = await db.organisationDataRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      kind: true,
      status: true,
      exportStorageKey: true,
      exportExpiresAt: true,
      includeSealedValues: true,
    },
  });
  if (!request) throw notFound('Data request', { requestId });
  return request;
}

/**
 * A link to a ready export, valid for ORGANISATION_EXPORT_LINK_SECONDS
 * (storage refuses anything over its 300-second cap). The route audits
 * every link it gives.
 *
 * @param db - The tenant client in the route's transaction
 * @param storage - Makes the link; checks the key is this organisation's export
 * @param actor - The owner
 * @param request - The export request and the time
 * @throws AppError not_found for a request of another organisation or not an export;
 *   conflict when it is not ready or its 7 days have passed
 */
export async function createOrganisationExportLink(
  db: TenantTransaction,
  storage: DocumentStorage,
  actor: StaffSessionActor,
  request: { requestId: string; now: Date },
): Promise<OrganisationExportLink & { sensitive: boolean }> {
  const stored = await loadRequest(db, request.requestId);
  if (stored.kind !== 'export') throw notFound('Data request', { requestId: stored.id });
  const expiresAt = stored.exportExpiresAt?.getTime() ?? 0;
  if (stored.status !== 'ready' || !stored.exportStorageKey || expiresAt <= request.now.getTime()) {
    throw new AppError('conflict', EXPORT_NOT_READY, { logContext: { requestId: stored.id } });
  }
  const url = storage.createExportDownloadUrl({
    orgId: actor.orgId,
    storageKey: stored.exportStorageKey,
    ttlSeconds: ORGANISATION_EXPORT_LINK_SECONDS,
  });
  return {
    requestId: stored.id,
    url,
    expiresInSeconds: ORGANISATION_EXPORT_LINK_SECONDS,
    sensitive: stored.includeSealedValues === true,
  };
}

/**
 * Records the owner's request to delete the organisation, due in 30 days.
 * Deletes nothing: Admissions OS sees it in the admin portal, and the
 * retention service carries it out once it exists.
 *
 * @param db - The tenant client in the route's transaction
 * @param directory - For the organisation's name
 * @param actor - The owner
 * @param body - The name, typed by the owner
 * @param context - The time and the HTTP request
 * @throws AppError invalid_input when the name does not match, never echoing it;
 *   conflict when a deletion request is already open
 */
export async function requestOrganisationDeletion(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: StaffSessionActor,
  body: RequestOrganisationDeletionBody,
  context: Pick<DataRequestContext, 'now'>,
): Promise<{ requestId: string }> {
  await assertOrganisationNameConfirmed(
    directory,
    actor.orgId,
    body.confirmOrganisationName,
    'body.confirmOrganisationName',
  );
  await assertNoOpenRequest(db, 'deletion', DELETION_ALREADY_OPEN);
  const memberId = await findActorMemberId(db, actor);
  const created = await db.organisationDataRequest.create({
    data: {
      orgId: actor.orgId,
      kind: 'deletion',
      status: 'requested',
      requestedByMemberId: memberId,
      requestedAt: context.now,
      dueAt: dueDateFrom(context.now),
    },
    select: { id: true },
  });
  return { requestId: created.id };
}

/**
 * Withdraws an open deletion request.
 *
 * @throws AppError not_found; conflict when it is an export or no longer open
 */
export async function withdrawOrganisationDeletion(
  db: TenantTransaction,
  actor: StaffSessionActor,
  request: { requestId: string; now: Date },
): Promise<{ requestId: string }> {
  const stored = await loadRequest(db, request.requestId);
  if (!canMoveOrganisationDataRequest(stored.kind, stored.status, 'withdrawn')) {
    throw new AppError('conflict', NOT_WITHDRAWABLE, { logContext: { requestId: stored.id } });
  }
  const memberId = await findActorMemberId(db, actor);
  // Conditional, so a request completed a moment earlier is never reopened as withdrawn.
  const withdrawn = await db.organisationDataRequest.updateMany({
    where: { id: stored.id, kind: 'deletion', status: 'requested' },
    data: { status: 'withdrawn', withdrawnByMemberId: memberId, withdrawnAt: request.now },
  });
  if (withdrawn.count !== 1) {
    throw new AppError('conflict', NOT_WITHDRAWABLE, { logContext: { requestId: stored.id } });
  }
  return { requestId: stored.id };
}
