import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './api-client';
import { createQueryClient, shouldRetry } from './query-client';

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

describe('createQueryClient', () => {
  function failingRead(client: ReturnType<typeof createQueryClient>, error: Error) {
    return client
      .query({ queryKey: ['synthetic'], queryFn: () => Promise.reject(error), retry: false })
      .catch(() => undefined);
  }

  it('reports a read refused for an ended session', async () => {
    const onUnauthenticated = vi.fn();
    const client = createQueryClient({ onUnauthenticated });
    await failingRead(client, new ApiError({ code: 'unauthenticated', message: 'x', status: 401 }));
    expect(onUnauthenticated).toHaveBeenCalledOnce();
  });

  it('does not report other failures as an ended session', async () => {
    const onUnauthenticated = vi.fn();
    const client = createQueryClient({ onUnauthenticated });
    await failingRead(client, apiError(500));
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });
});
