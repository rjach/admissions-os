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

describe('changes refused by a restriction', () => {
  async function runFailingChange(client: ReturnType<typeof createQueryClient>, error: Error) {
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(error) })
      .execute(undefined)
      .catch(() => undefined);
  }

  it.each(['organisation_suspended', 'support_read_only'] as const)(
    'reports %s once, by its code',
    async (code) => {
      const onRestricted = vi.fn();
      const client = createQueryClient({ onRestricted });
      await runFailingChange(client, new ApiError({ code, message: 'x', status: 403 }));
      expect(onRestricted).toHaveBeenCalledExactlyOnceWith(code);
    },
  );

  it.each([
    new ApiError({ code: 'conflict', message: 'x', status: 409 }),
    new TypeError('offline'),
  ])('leaves other failures to the screen: %s', async (error) => {
    const onRestricted = vi.fn();
    const client = createQueryClient({ onRestricted });
    await runFailingChange(client, error);
    expect(onRestricted).not.toHaveBeenCalled();
  });
});
