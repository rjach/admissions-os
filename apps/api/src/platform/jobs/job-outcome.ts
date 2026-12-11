import { TenantContextMissingError } from '../context';
import { TenantScopeError } from '../db/tenant-scope';
import { AppError } from '../errors';
import { JobError, LeaseLostError, RUNNER_ERROR_CODES } from './job-definition';
import { isWriteConflict } from './job-store';

/**
 * What a handler's error means for its job: the code the runner records,
 * whether it tries again, and whether a person must be told. The runner and
 * any handler that records a final failure on its own record both read this,
 * so the two cannot disagree about which attempt is the last.
 */

export interface JobOutcome {
  code: string;
  retry: boolean;
  /** A bug or an outage: reported, not only logged. */
  unexpected: boolean;
}

/** Retried AppError codes: a record that changed meanwhile, or a fault that may pass. */
const RETRIED_APP_ERRORS = new Set(['conflict', 'internal']);

/**
 * Decides what a handler's error means for the job. Tenant guard errors end
 * the job at once and are reported: they are bugs, and retrying a bug that
 * crossed a tenant boundary is never right.
 *
 * @param error - What the handler threw
 * @returns The code to record, whether to retry, and whether to report
 */
export function jobOutcomeOf(error: unknown): JobOutcome {
  if (error instanceof JobError) {
    return { code: error.code, retry: error.retry, unexpected: error.report };
  }
  if (error instanceof TenantScopeError || error instanceof TenantContextMissingError) {
    return { code: RUNNER_ERROR_CODES.tenantScope, retry: false, unexpected: true };
  }
  if (error instanceof AppError) {
    return {
      code: error.code,
      retry: RETRIED_APP_ERRORS.has(error.code),
      unexpected: error.code === 'internal',
    };
  }
  if (isWriteConflict(error)) {
    return { code: RUNNER_ERROR_CODES.writeConflict, retry: true, unexpected: false };
  }
  return { code: RUNNER_ERROR_CODES.unexpected, retry: true, unexpected: true };
}

/**
 * Whether the runner will mark the job failed after this error, rather than
 * try it again. A lost lease is never final here: another worker holds the job.
 *
 * @param error - What the handler threw, or is about to throw
 * @param job - The attempt that failed, from 1, and the kind's attempts
 * @returns True when no further attempt will run
 */
export function isFinalJobFailure(
  error: unknown,
  job: { attempt: number; maxAttempts: number },
): boolean {
  if (error instanceof LeaseLostError) return false;
  return !jobOutcomeOf(error).retry || job.attempt >= job.maxAttempts;
}
