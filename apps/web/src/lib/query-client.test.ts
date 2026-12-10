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

describe('reads refused because the session ended', () => {
  async function runFailingRead(
    client: ReturnType<typeof createQueryClient>,
    error: Error,
    meta?: Record<string, unknown>,
  ) {
    await client
      .query({ queryKey: ['synthetic'], queryFn: () => Promise.reject(error), meta })
      .catch(() => undefined);
  }

  it.each(['unauthenticated', 'support_session_ended'] as const)(
    'hands %s to the app with the refusal',
    async (code) => {
      const onUnauthenticated = vi.fn();
      const client = createQueryClient({ onUnauthenticated });
      const refusal = new ApiError({ code, message: 'x', status: 401 });
      await runFailingRead(client, refusal);
      expect(onUnauthenticated).toHaveBeenCalledExactlyOnceWith(refusal);
    },
  );

  it('leaves the session read to its own readers', async () => {
    const onUnauthenticated = vi.fn();
    const client = createQueryClient({ onUnauthenticated });
    const refusal = new ApiError({ code: 'support_session_ended', message: 'x', status: 401 });
    await runFailingRead(client, refusal, { readsSession: true });
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });
});
