import type { TenantTransaction } from '../db/database';
import {
  parseJobPayload,
  type JobDefinition,
  type JobPayload,
  type JobStatus,
} from './job-definition';

/** Who and what queued a job: the organisation, the user if any, and the request. */
export interface JobOrigin {
  orgId: string;
  userId: string | null;
  requestId: string;
}

/**
 * Queues a job inside the caller's transaction, so the change that needs the
 * job and the job itself commit together or not at all.
 *
 * @param transaction - The tenant client in the caller's transaction
 * @param origin - The organisation (from the session or the job's actor), user and request
 * @param definition - The kind
 * @param payload - IDs only, checked against the kind
 * @param runAfter - The earliest time it may run
 * @returns The new job's ID
 * @throws Error when the payload does not match the kind: a programming error, never input
 */
export async function enqueueJob<TKey extends string>(
  transaction: TenantTransaction,
  origin: JobOrigin,
  definition: JobDefinition<TKey>,
  payload: JobPayload<TKey>,
  runAfter: Date,
): Promise<{ jobId: string }> {
  const checked = parseJobPayload(definition, payload);
  if (!checked) {
    throw new Error(`The payload for a ${definition.kind} job does not match its kind.`);
  }
  const created = await transaction.job.create({
    data: {
      orgId: origin.orgId,
      kind: definition.kind,
      payload: checked,
      resourceType: definition.resourceType,
      resourceId: checked[definition.resourceKey],
      maxAttempts: definition.maxAttempts,
      runAfter,
      enqueuedByUserId: origin.userId,
      requestId: origin.requestId,
    },
    select: { id: true },
  });
  return { jobId: created.id };
}

/** Where the latest job of one kind on one record stands. */
export interface JobState {
  id: string;
  status: JobStatus;
  attempts: number;
  lastErrorCode: string | null;
}

/**
 * The latest job of one kind on one record, for status reads.
 *
 * @param db - The tenant client
 * @param definition - The kind
 * @param resourceId - The record
 * @returns The job's state, or null when none was queued
 */
export async function latestJobOn(
  db: Pick<TenantTransaction, 'job'>,
  definition: JobDefinition<string>,
  resourceId: string,
): Promise<JobState | null> {
  return db.job.findFirst({
    where: { resourceType: definition.resourceType, resourceId, kind: definition.kind },
    orderBy: { id: 'desc' },
    select: { id: true, status: true, attempts: true, lastErrorCode: true },
  });
}

/**
 * The latest job of one kind on each of several records, in one query.
 *
 * @param db - The tenant client
 * @param definition - The kind
 * @param resourceIds - The records; bounded by the caller
 * @returns The latest job by record ID
 */
export async function latestJobsOn(
  db: Pick<TenantTransaction, 'job'>,
  definition: JobDefinition<string>,
  resourceIds: readonly string[],
): Promise<ReadonlyMap<string, JobState>> {
  if (resourceIds.length === 0) return new Map();
  const rows = await db.job.findMany({
    where: {
      resourceType: definition.resourceType,
      resourceId: { in: [...resourceIds] },
      kind: definition.kind,
    },
    orderBy: { id: 'desc' },
    select: { id: true, resourceId: true, status: true, attempts: true, lastErrorCode: true },
  });
  const latest = new Map<string, JobState>();
  for (const { resourceId, ...state } of rows) {
    if (!latest.has(resourceId)) latest.set(resourceId, state);
  }
  return latest;
}

/** A job that each active organisation always has one run of, queued by the runner itself. */
export interface RecurringJob {
  definition: JobDefinition<string>;
  /** The payload of one organisation's run: IDs only. */
  payloadFor(orgId: string): JobPayload<string>;
  /** When the run is due, for an organisation that has none pending. */
  firstRunAt(now: Date): Date;
}

const PENDING_JOB_STATUSES: JobStatus[] = ['queued', 'running'];

/**
 * Queues a job unless one of its kind on the same record is already queued or
 * running, inside the caller's transaction. A recurring job's handler calls
 * it to queue its next run; the runner calls it to start one for an
 * organisation that has none.
 *
 * Two checks at once could both see nothing pending and both queue: a read is
 * not a lock on MongoDB. So the organisation's `JobSchedule` row for the kind
 * is written first; a second transaction writing it at the same time gets a
 * write conflict (or, for the first row, a unique-index refusal) and rolls
 * back, and at most one job is ever pending.
 *
 * @param transaction - The tenant client in the caller's transaction
 * @param origin - The organisation, user and request
 * @param definition - The kind
 * @param payload - IDs only, checked against the kind
 * @param runAfter - When a newly queued job may run
 * @returns The pending job's ID, and whether this call queued it
 * @throws The database's write conflict or unique-index error when another transaction scheduled at the same moment
 */
export async function ensureJobQueued<TKey extends string>(
  transaction: TenantTransaction,
  origin: JobOrigin,
  definition: JobDefinition<TKey>,
  payload: JobPayload<TKey>,
  runAfter: Date,
): Promise<{ jobId: string; queued: boolean }> {
  const checked = parseJobPayload(definition, payload);
  if (!checked) {
    throw new Error(`The payload for a ${definition.kind} job does not match its kind.`);
  }
  await transaction.jobSchedule.upsert({
    where: { orgId_kind: { orgId: origin.orgId, kind: definition.kind } },
    create: { orgId: origin.orgId, kind: definition.kind, version: 1 },
    update: { version: { increment: 1 } },
    select: { id: true },
  });
  const pending = await transaction.job.findFirst({
    where: {
      kind: definition.kind,
      resourceType: definition.resourceType,
      resourceId: checked[definition.resourceKey],
      status: { in: PENDING_JOB_STATUSES },
    },
    select: { id: true },
  });
  if (pending) return { jobId: pending.id, queued: false };
  const { jobId } = await enqueueJob(transaction, origin, definition, checked, runAfter);
  return { jobId, queued: true };
}
