import type { TenantDb, TenantTransaction } from '../db/database';
import { LeaseLostError } from './job-definition';

/**
 * The job queue's reads and writes, through the tenant client. Every call runs
 * inside one organisation's context, so a worker can only see and change that
 * organisation's jobs.
 *
 * Claims are compare-and-set writes inside a transaction. Prisma's conditional
 * `updateMany` on MongoDB reads the matching IDs and then writes them in two
 * steps, so on its own two workers could both "win" the same job. Inside a
 * transaction the second writer gets a write conflict instead, and loses.
 */

/** A job due to run, as the claim reads it. */
export interface DueJob {
  id: string;
  kind: string;
  status: 'queued' | 'running';
  attempts: number;
  maxAttempts: number;
  payload: unknown;
  enqueuedByUserId: string | null;
}

// Prisma's code for a transaction that lost a write conflict. Read structurally:
// only platform/db may import the Prisma client's error classes.
const WRITE_CONFLICT_CODE = 'P2034';

/** Whether an error is a transaction that lost a write conflict with another one. */
export function isWriteConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === WRITE_CONFLICT_CODE
  );
}

// Prisma's code for a unique index refusing a second row: two first schedules of one kind at once.
const UNIQUE_VIOLATION_CODE = 'P2002';

/** Whether an error is another transaction scheduling the same recurring job at the same moment. */
export function isScheduleRace(error: unknown): boolean {
  return (
    isWriteConflict(error) ||
    (typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === UNIQUE_VIOLATION_CODE)
  );
}

const NOT_RUNNING = { leaseOwner: null, leaseExpiresAt: null };

/** More work that commits with a job's final failure, or not at all. */
export type AlsoOnFailure = (transaction: TenantTransaction) => Promise<void>;

/**
 * The queue for the organisation in the current context.
 *
 * @param db - The tenant client (not a transaction)
 * @returns The queue operations
 */
export function createJobStore(db: TenantDb) {
  const held = (jobId: string, owner: string) => ({
    id: jobId,
    status: 'running' as const,
    leaseOwner: owner,
  });

  async function writeHeldIn(
    transaction: TenantTransaction,
    jobId: string,
    owner: string,
    data: Record<string, unknown>,
  ): Promise<boolean> {
    const result = await transaction.job.updateMany({ where: held(jobId, owner), data });
    return result.count === 1;
  }

  /**
   * A write that counts only while this worker holds the job. In its own
   * transaction, so a reclaim committed between the read and the write makes
   * it conflict instead of overwriting the new owner's state.
   */
  async function writeHeld(
    jobId: string,
    owner: string,
    data: Record<string, unknown>,
    alsoIn?: AlsoOnFailure,
  ): Promise<boolean> {
    try {
      return await db.$transaction(async (transaction) => {
        const written = await writeHeldIn(transaction, jobId, owner, data);
        if (written && alsoIn) await alsoIn(transaction);
        return written;
      });
    } catch (error) {
      if (isWriteConflict(error)) return false;
      throw error;
    }
  }

  return {
    /**
     * The next job to claim: the oldest queued one that is due, or a running
     * one whose worker stopped renewing its lease.
     *
     * @param now - The time due is measured against
     * @param kinds - Only these kinds, for a suspended organisation. Unset: every kind
     */
    async findDue(now: Date, kinds?: readonly string[]): Promise<DueJob | null> {
      const row = await db.job.findFirst({
        where: {
          ...(kinds ? { kind: { in: [...kinds] } } : {}),
          OR: [
            { status: 'queued', runAfter: { lte: now } },
            { status: 'running', leaseExpiresAt: { lt: now } },
          ],
        },
        orderBy: { runAfter: 'asc' },
        select: {
          id: true,
          kind: true,
          status: true,
          attempts: true,
          maxAttempts: true,
          payload: true,
          enqueuedByUserId: true,
        },
      });
      if (!row || (row.status !== 'queued' && row.status !== 'running')) return null;
      return { ...row, status: row.status };
    },

    /**
     * Takes the job for one worker, if nobody took it since it was read.
     *
     * @returns Whether this worker holds the job now
     */
    async claim(job: DueJob, owner: string, now: Date, leaseMs: number): Promise<boolean> {
      const stillDue =
        job.status === 'queued'
          ? { status: 'queued' as const, runAfter: { lte: now } }
          : { status: 'running' as const, leaseExpiresAt: { lt: now } };
      try {
        const result = await db.$transaction((transaction) =>
          transaction.job.updateMany({
            where: { id: job.id, attempts: job.attempts, ...stillDue },
            data: {
              status: 'running',
              attempts: { increment: 1 },
              leaseOwner: owner,
              leaseExpiresAt: new Date(now.getTime() + leaseMs),
            },
          }),
        );
        return result.count === 1;
      } catch (error) {
        if (isWriteConflict(error)) return false;
        throw error;
      }
    },

    /** Ends a running job whose lease ran out and has no attempt left. */
    async failAbandoned(
      job: DueJob,
      now: Date,
      code: string,
      alsoIn?: AlsoOnFailure,
    ): Promise<boolean> {
      try {
        return await db.$transaction(async (transaction) => {
          const result = await transaction.job.updateMany({
            where: {
              id: job.id,
              attempts: job.attempts,
              status: 'running',
              leaseExpiresAt: { lt: now },
            },
            data: { status: 'failed', lastErrorCode: code, finishedAt: now, ...NOT_RUNNING },
          });
          if (result.count === 1 && alsoIn) await alsoIn(transaction);
          return result.count === 1;
        });
      } catch (error) {
        if (isWriteConflict(error)) return false;
        throw error;
      }
    },

    /** Extends the lease. False when another worker holds the job now. */
    renew(jobId: string, owner: string, now: Date, leaseMs: number): Promise<boolean> {
      return writeHeld(jobId, owner, { leaseExpiresAt: new Date(now.getTime() + leaseMs) });
    },

    /**
     * Extends the lease inside a transaction, so that transaction conflicts with any reclaim.
     *
     * @throws LeaseLostError when another worker holds the job now
     */
    async holdIn(
      transaction: TenantTransaction,
      jobId: string,
      owner: string,
      now: Date,
      leaseMs: number,
    ): Promise<void> {
      const ok = await writeHeldIn(transaction, jobId, owner, {
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
      });
      if (!ok) throw new LeaseLostError(jobId);
    },

    /**
     * Marks the job succeeded inside the handler's transaction.
     *
     * @throws LeaseLostError when another worker holds the job now
     */
    async completeIn(
      transaction: TenantTransaction,
      jobId: string,
      owner: string,
      now: Date,
    ): Promise<void> {
      const ok = await writeHeldIn(transaction, jobId, owner, {
        status: 'succeeded',
        finishedAt: now,
        lastErrorCode: null,
        ...NOT_RUNNING,
      });
      if (!ok) throw new LeaseLostError(jobId);
    },

    /** Marks the job succeeded. False when another worker holds it now. */
    complete(jobId: string, owner: string, now: Date): Promise<boolean> {
      return writeHeld(jobId, owner, {
        status: 'succeeded',
        finishedAt: now,
        lastErrorCode: null,
        ...NOT_RUNNING,
      });
    },

    /** Puts the job back in the queue to run again after `runAfter`. */
    retryLater(jobId: string, owner: string, runAfter: Date, code: string): Promise<boolean> {
      return writeHeld(jobId, owner, {
        status: 'queued',
        runAfter,
        lastErrorCode: code,
        ...NOT_RUNNING,
      });
    },

    /** Ends the job as failed. */
    fail(
      jobId: string,
      owner: string,
      now: Date,
      code: string,
      alsoIn?: AlsoOnFailure,
    ): Promise<boolean> {
      return writeHeld(
        jobId,
        owner,
        { status: 'failed', finishedAt: now, lastErrorCode: code, ...NOT_RUNNING },
        alsoIn,
      );
    },

    /**
     * Gives the job back at shutdown, without counting the attempt: it did not
     * fail, the worker stopped. Its writes so far commit or roll back on their own.
     */
    release(jobId: string, owner: string): Promise<boolean> {
      return writeHeld(jobId, owner, {
        status: 'queued',
        attempts: { decrement: 1 },
        ...NOT_RUNNING,
      });
    },
  };
}

export type JobStore = ReturnType<typeof createJobStore>;
