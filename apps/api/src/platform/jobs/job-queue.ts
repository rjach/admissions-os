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
