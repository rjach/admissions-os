import { describe, expect, it, vi } from 'vitest';
import type { TenantTransaction } from '../db/database';
import {
  checkOneTimeCode,
  CODE_SEND_WINDOW_MS,
  createOneTimeCode,
  hashOneTimeCode,
  issueOneTimeCode,
  maskEmail,
  MAX_CODES_PER_WINDOW,
  PORTAL_CODE_LIFETIME_MS,
} from './portal-code';

const ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const NOW = new Date('2026-12-08T10:00:00.000Z');

function fakeAccounts(stored: { codeHash: string | null }) {
  const portalAccount = {
    findUnique: vi.fn().mockResolvedValue(stored),
    update: vi.fn().mockResolvedValue({ id: ACCOUNT }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  return { db: { portalAccount } as unknown as TenantTransaction, portalAccount };
}

describe('one-time codes', () => {
  it('are six digits', () => {
    for (let index = 0; index < 50; index++) expect(createOneTimeCode()).toMatch(/^\d{6}$/);
  });

  it('hash differently for two accounts', () => {
    expect(hashOneTimeCode(ACCOUNT, '123456')).not.toBe(
      hashOneTimeCode('cccccccccccccccccccccccc', '123456'),
    );
  });

  it.each([
    ['nobody@synthetic.invalid', 'n•••@synthetic.invalid'],
    ['a@synthetic.invalid', 'a•••@synthetic.invalid'],
    ['no-at-sign', '•••'],
    ['@synthetic.invalid', '•••'],
  ])('masks %s as %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});

describe('issueOneTimeCode', () => {
  it('stores only the hash, with a ten-minute expiry and fresh tries', async () => {
    const { db, portalAccount } = fakeAccounts({ codeHash: null });
    const issued = await issueOneTimeCode(db, { id: ACCOUNT, codeSentAt: [] }, NOW);
    expect(issued?.expiresAt).toEqual(new Date(NOW.getTime() + PORTAL_CODE_LIFETIME_MS));
    const data = (portalAccount.update.mock.calls[0]?.[0] as { data: Record<string, unknown> })
      .data;
    expect(data.codeHash).toBe(hashOneTimeCode(ACCOUNT, issued?.code ?? ''));
    expect(JSON.stringify(data)).not.toContain(`"${issued?.code ?? 'x'}"`);
    expect(data.codeAttemptCount).toBe(0);
  });

  it('sends nothing once the window has its share of codes', async () => {
    const { db, portalAccount } = fakeAccounts({ codeHash: null });
    const sent = Array.from({ length: MAX_CODES_PER_WINDOW }, () => NOW);
    expect(await issueOneTimeCode(db, { id: ACCOUNT, codeSentAt: sent }, NOW)).toBeNull();
    expect(portalAccount.update).not.toHaveBeenCalled();
  });

  it('forgets sends older than the window', async () => {
    const { db } = fakeAccounts({ codeHash: null });
    const old = new Date(NOW.getTime() - CODE_SEND_WINDOW_MS);
    const sent = Array.from({ length: MAX_CODES_PER_WINDOW }, () => old);
    expect(await issueOneTimeCode(db, { id: ACCOUNT, codeSentAt: sent }, NOW)).not.toBeNull();
  });
});

describe('checkOneTimeCode', () => {
  const stored = { codeHash: hashOneTimeCode(ACCOUNT, '123456') };

  it('accepts the right code and uses it up', async () => {
    const { db, portalAccount } = fakeAccounts(stored);
    expect(await checkOneTimeCode(db, ACCOUNT, '123456', NOW)).toBe('accepted');
    expect(portalAccount.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ codeHash: null }) as unknown,
      }),
    );
  });

  it('answers no_code when no code was sent', async () => {
    const { db } = fakeAccounts({ codeHash: null });
    expect(await checkOneTimeCode(db, ACCOUNT, '123456', NOW)).toBe('no_code');
  });

  it('answers no_code without checking when no try can be claimed', async () => {
    const { db, portalAccount } = fakeAccounts(stored);
    portalAccount.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await checkOneTimeCode(db, ACCOUNT, '123456', NOW)).toBe('no_code');
    expect(portalAccount.updateMany).toHaveBeenCalledTimes(1);
  });

  it('claims a try only on a live code under the limit', async () => {
    const { db, portalAccount } = fakeAccounts(stored);
    await checkOneTimeCode(db, ACCOUNT, '000000', NOW);
    expect(portalAccount.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: {
        codeHash: stored.codeHash,
        codeExpiresAt: { gt: NOW },
        codeAttemptCount: { lt: 5 },
      },
    });
  });

  it('answers wrong while tries remain', async () => {
    const { db, portalAccount } = fakeAccounts(stored);
    portalAccount.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    expect(await checkOneTimeCode(db, ACCOUNT, '000000', NOW)).toBe('wrong');
  });

  it('clears the code when a wrong try used the last one', async () => {
    const { db, portalAccount } = fakeAccounts(stored);
    portalAccount.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });
    expect(await checkOneTimeCode(db, ACCOUNT, '000000', NOW)).toBe('exhausted');
  });
});
