import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError } from '../../platform/errors';
import { setFlag } from './admin-flags.service';

const STAFF = 'dddddddddddddddddddddddd';
const BODY = {
  key: 'ai.document_reading',
  enabled: true,
  reason: 'Synthetic reason for a unit test.',
} as const;

function dbWhoseUpsert(outcome: () => Promise<unknown>) {
  return {
    featureFlag: { upsert: vi.fn(outcome) },
    organisation: { findUnique: vi.fn().mockResolvedValue({ id: 'aaaaaaaaaaaaaaaaaaaaaaaa' }) },
  } as unknown as AdminTransaction;
}

describe('setFlag', () => {
  it('returns the flag it set', async () => {
    const db = dbWhoseUpsert(() => Promise.resolve({ id: 'f1' }));
    await expect(setFlag(db, BODY, STAFF)).resolves.toEqual({
      flagId: 'f1',
      organisationId: null,
    });
  });

  it.each(['P2034', 'P2002'])(
    'answers a retryable conflict, not an internal error, when another admin set the same flag at once (%s)',
    async (code) => {
      const db = dbWhoseUpsert(() =>
        Promise.reject(Object.assign(new Error('Synthetic write conflict'), { code })),
      );
      const refusal = await setFlag(db, BODY, STAFF).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(AppError);
      expect(refusal).toMatchObject({
        code: 'conflict',
        issues: [{ path: 'retry', message: 'concurrent_change' }],
      });
    },
  );

  it('lets any other failure through', async () => {
    const failure = new Error('Synthetic outage');
    const db = dbWhoseUpsert(() => Promise.reject(failure));
    await expect(setFlag(db, BODY, STAFF)).rejects.toBe(failure);
  });
});
