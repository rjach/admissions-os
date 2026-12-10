import { z } from 'zod';
import type { Actor } from '../context';
import type { TenantDb, TenantTransaction } from '../db/database';

/**
 * What a background job is: a kind, a payload of IDs only, and a handler.
 *
 * Platform code knows no business area. A module declares its kinds with
 * `defineJob` and attaches a handler with `handleJob`; server.ts gives the
 * runner the list. A job whose kind has no handler is never run.
 */

export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Failure codes the runner itself records. Handlers add their own with `JobError`. */
export const RUNNER_ERROR_CODES = {
  unknownKind: 'unknown_kind',
  payloadInvalid: 'payload_invalid',
  leaseExpired: 'lease_expired',
  tenantScope: 'tenant_scope',
  writeConflict: 'write_conflict',
  unexpected: 'unexpected',
} as const;

const KIND_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
/** A code names a failure; it cannot carry a value or a sentence. */
const ERROR_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/;

/** A job carries IDs only: each payload field is one ObjectId. */
export type JobPayload<TKey extends string> = Readonly<Record<TKey, string>>;

export interface JobDefinition<TKey extends string> {
  /** `area.verb`, for example `document.check`. */
  kind: string;
  /** The payload's fields. Each holds one ObjectId and nothing else. */
  payloadIds: readonly TKey[];
  /** What the job works on, for status reads and logs, for example `document`. */
  resourceType: string;
  /** The payload field that names that resource. */
  resourceKey: TKey;
  /** Claims before the job is marked failed. At least 1. */
  maxAttempts: number;
  /**
   * Whether the job runs while its organisation is suspended. Unset means no:
   * it waits, queued, until the organisation is restored. Mark only work a
   * suspended organisation is promised (`12-platform-admin.md`, "Suspension"):
   * exporting its data and paying. Never sends, AI or document checks.
   */
  runsWhileSuspended?: true;
}

/** A failure a handler expects. `retry` false ends the job at once. */
export class JobError extends Error {
  readonly code: string;
  readonly retry: boolean;
  /** Whether a person must look, so the runner reports it as well as logging it. */
  readonly report: boolean;

  /**
   * @param code - A failure code such as `check_unfinished`. Never a value or a sentence
   * @param retry - Whether another attempt could succeed
   * @param options - `report`: the failure left something only a person can put right
   * @throws Error when the code is not a plain code
   */
  constructor(code: string, retry: boolean, options: { report?: boolean } = {}) {
    if (!ERROR_CODE_PATTERN.test(code)) throw new Error('A job error code must be a plain code.');
    super(`Job failed: ${code}`);
    this.name = 'JobError';
    this.code = code;
    this.retry = retry;
    this.report = options.report ?? false;
  }
}

/** The job was claimed by another worker after this one's lease ran out. Its writes roll back. */
export class LeaseLostError extends Error {
  constructor(jobId: string) {
    super(`The lease on job ${jobId} is no longer held by this worker.`);
    this.name = 'LeaseLostError';
  }
}

/** Log lines from a job carry its ID, kind and organisation, and codes. Never payload values. */
export interface JobLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
  error(fields: Record<string, unknown>, message: string): void;
}

export interface JobContext<TPayload> {
  job: { id: string; kind: string; orgId: string; attempt: number; maxAttempts: number };
  payload: TPayload;
  /** The user whose request queued the job, or null. */
  enqueuedByUserId: string | null;
  /** The system actor of the job's organisation. The tenant client is scoped to it. */
  actor: Actor;
  /** The tenant client, outside any transaction. Open short transactions for changes. */
  db: TenantDb;
  /** `job:<id>`: written on the job's audit events. */
  requestId: string;
  now: () => Date;
  logger: JobLogger;
  /** Aborted when this worker loses the lease or shuts down. Stop at the next safe point. */
  signal: AbortSignal;
  /**
   * Marks the job succeeded inside the handler's last transaction, so the
   * change and the job's end commit together.
   *
   * @throws LeaseLostError when another worker holds the job now; the transaction rolls back
   */
  completeIn(transaction: TenantTransaction): Promise<void>;
  /**
   * Checks inside a transaction that this worker still holds the job, and
   * extends the lease. The transaction then conflicts with any reclaim.
   *
   * @throws LeaseLostError when another worker holds the job now
   */
  holdLeaseIn(transaction: TenantTransaction): Promise<void>;
}

/** What a kind's failure hook is told about a job that has failed for good. */
export interface FailedJobContext<TPayload> {
  job: { id: string; kind: string; orgId: string };
  payload: TPayload;
  /** The user whose request queued the job, or null. */
  enqueuedByUserId: string | null;
  /** The system actor of the job's organisation. */
  actor: Actor;
  /** `job:<id>`: written on the hook's audit events. */
  requestId: string;
  /** The code the job failed with, as the runner records it. */
  code: string;
}

/**
 * Records a job's final failure on the record it works on, inside the
 * transaction that marks the job failed, so the two cannot disagree.
 */
export type JobFailureHook<TPayload> = (
  context: FailedJobContext<TPayload>,
  transaction: TenantTransaction,
) => Promise<void>;

/** A handler with its definition, ready for the runner. */
export interface RegisteredJob {
  definition: JobDefinition<string>;
  run(context: JobContext<JobPayload<string>>): Promise<void>;
  /**
   * Runs when the job fails for good, whichever way: a failure that is not
   * retried, the last attempt, or a worker that died on the last attempt.
   * Never for a payload that does not parse.
   */
  onFailed?(
    context: FailedJobContext<JobPayload<string>>,
    transaction: TenantTransaction,
  ): Promise<void>;
}

/**
 * Declares a job kind.
 *
 * @param definition - Kind, ID fields, resource and attempts
 * @returns The same definition, checked
 * @throws Error for a malformed kind, no attempts, or a resource key that is not a payload field
 */
export function defineJob<const TKey extends string>(
  definition: JobDefinition<TKey>,
): JobDefinition<TKey> {
  if (!KIND_PATTERN.test(definition.kind)) {
    throw new Error(`Job kind ${definition.kind} must look like area.verb.`);
  }
  if (!Number.isInteger(definition.maxAttempts) || definition.maxAttempts < 1) {
    throw new Error(`Job kind ${definition.kind} needs at least one attempt.`);
  }
  if (!definition.payloadIds.includes(definition.resourceKey)) {
    throw new Error(`Job kind ${definition.kind}: the resource key must be a payload field.`);
  }
  return definition;
}

function payloadSchemaOf(definition: JobDefinition<string>) {
  const shape = Object.fromEntries(
    definition.payloadIds.map((key) => [key, z.string().regex(OBJECT_ID_PATTERN)]),
  );
  return z.strictObject(shape);
}

/**
 * Reads a stored or offered payload against its kind: exactly the kind's
 * fields, each an ObjectId.
 *
 * @returns The payload, or undefined when it does not match
 */
export function parseJobPayload<TKey extends string>(
  definition: JobDefinition<TKey>,
  value: unknown,
): JobPayload<TKey> | undefined {
  const parsed = payloadSchemaOf(definition).safeParse(value);
  // The schema has exactly the keys in `payloadIds`, each a string.
  return parsed.success ? (parsed.data as JobPayload<TKey>) : undefined;
}

/**
 * Attaches a handler to a job kind.
 *
 * @param definition - The kind
 * @param run - The work. Throw `JobError` for an expected failure
 * @param hooks - `onFailed`: records the final failure on the job's record
 * @returns The job, for the runner's list
 */
export function handleJob<TKey extends string>(
  definition: JobDefinition<TKey>,
  run: (context: JobContext<JobPayload<TKey>>) => Promise<void>,
  hooks: { onFailed?: JobFailureHook<JobPayload<TKey>> } = {},
): RegisteredJob {
  const { onFailed } = hooks;
  return onFailed ? { definition, run, onFailed } : { definition, run };
}

/**
 * The runner's lookup from kind to handler.
 *
 * @throws Error when two handlers claim one kind
 */
export function createJobRegistry(
  jobs: readonly RegisteredJob[],
): ReadonlyMap<string, RegisteredJob> {
  const registry = new Map<string, RegisteredJob>();
  for (const job of jobs) {
    if (registry.has(job.definition.kind)) {
      throw new Error(`Job kind ${job.definition.kind} has two handlers.`);
    }
    registry.set(job.definition.kind, job);
  }
  return registry;
}

/**
 * Whether a value is a plain failure code, safe to store and log.
 *
 * @param code - The candidate
 */
export function isPlainErrorCode(code: string): boolean {
  return ERROR_CODE_PATTERN.test(code);
}
