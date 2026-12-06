import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { shouldRetry } from './query-client';

function apiError(status: number): ApiError {
  return new ApiError({ code: 'internal', message: 'x', status });
}

describe('shouldRetry', () => {
  it.each([400, 401, 403, 404, 409, 429])('does not retry a %s answer', (status) => {
    expect(shouldRetry(0, apiError(status))).toBe(false);
  });

  it.each([500, 502, 503])('retries a %s answer', (status) => {
    expect(shouldRetry(0, apiError(status))).toBe(true);
  });

  it('retries a network failure', () => {
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true);
  });

  it('gives up after two retries', () => {
    expect(shouldRetry(2, apiError(503))).toBe(false);
  });
});
