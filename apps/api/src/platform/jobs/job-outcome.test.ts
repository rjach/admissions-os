import { describe, expect, it } from 'vitest';
import { TenantContextMissingError } from '../context';
import { TenantScopeError } from '../db/tenant-scope';
import { AppError } from '../errors';
import { JobError, LeaseLostError } from './job-definition';
import { isFinalJobFailure, jobOutcomeOf } from './job-outcome';

const FIRST_OF_THREE = { attempt: 1, maxAttempts: 3 };
const LAST_OF_THREE = { attempt: 3, maxAttempts: 3 };

const FINAL_AT_ONCE: [string, unknown][] = [
  ['a JobError without retry', new JobError('request_missing', false)],
  ['an AppError the runner does not retry', new AppError('storage_not_configured', 'Not set up')],
  ['a tenant guard error', new TenantScopeError('synthetic')],
  ['a missing tenant context', new TenantContextMissingError('synthetic')],
];

describe('isFinalJobFailure', () => {
  it.each(FINAL_AT_ONCE)('is final on the first attempt for %s', (_case, error) => {
    expect(isFinalJobFailure(error, FIRST_OF_THREE)).toBe(true);
  });

  it.each([
    ['a JobError with retry', new JobError('meta_unreachable', true)],
    ['a conflict', new AppError('conflict', 'Changed meanwhile')],
    ['an internal error', new AppError('internal', 'Failed')],
    ['an unexpected error', new Error('synthetic')],
  ])('is not final before the last attempt for %s', (_case, error) => {
    expect(isFinalJobFailure(error, FIRST_OF_THREE)).toBe(false);
  });

  it.each([
    ['a JobError with retry', new JobError('meta_unreachable', true)],
    ['an unexpected error', new Error('synthetic')],
  ])('is final on the last attempt for %s', (_case, error) => {
    expect(isFinalJobFailure(error, LAST_OF_THREE)).toBe(true);
  });

  it('is never final for a lost lease: another worker holds the job', () => {
    expect(isFinalJobFailure(new LeaseLostError('synthetic'), LAST_OF_THREE)).toBe(false);
  });
});

describe('jobOutcomeOf', () => {
  it('keeps an AppError code and does not retry one outside the retried set', () => {
    expect(jobOutcomeOf(new AppError('storage_not_configured', 'Not set up'))).toEqual({
      code: 'storage_not_configured',
      retry: false,
      unexpected: false,
    });
  });
});
