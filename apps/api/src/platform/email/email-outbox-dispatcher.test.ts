import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/database';
import { deriveFieldKey } from '../field-encryption';
import { hashOneTimeCode } from '../portal-auth/portal-code';
import { enqueuePlatformEmail, enqueuePortalCodeEmail } from './email-outbox';
import { createEmailOutboxDispatcher } from './email-outbox-dispatcher';
import type { TransactionalEmail } from './resend-email';
import { staffInviteEmail } from './resend-email';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const NOW = new Date('2026-12-13T12:00:00.000Z');
const KEY = deriveFieldKey(randomBytes(32));

const logger = { info: vi.fn(), warn: vi.fn() };

describe('durable email outbox dispatcher', () => {
  it('claims and sends a platform message with the persisted provider receipt', async () => {
    let stored: Record<string, unknown> = {};
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      await Promise.resolve();
      stored = { id: 'outbox-1', ...data };
      return { id: 'outbox-1' };
    });
    await enqueuePlatformEmail(
      { platformEmailOutbox: { create } } as never,
      KEY,
      staffInviteEmail('staff@synthetic.invalid', 'https://synthetic.invalid/invite#token=secret'),
    );
    const workerRows = {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve([{ id: 'outbox-1', attempts: stored.attempts ?? 0 }]),
        ),
      findUnique: vi.fn().mockImplementation(() =>
        Promise.resolve({
          id: 'outbox-1',
          payloadSealed: stored.payloadSealed,
          claimId: stored.claimId,
        }),
      ),
      count: vi.fn().mockResolvedValue(1),
      updateMany: vi
        .fn()
        .mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
          await Promise.resolve();
          stored = { ...stored, ...data };
          return { count: 1 };
        }),
    };
    const providerUpdate = vi
      .fn()
      .mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        await Promise.resolve();
        stored = { ...stored, ...data };
        return { count: 1 };
      });
    const sender = {
      send: vi.fn().mockResolvedValue('accepted'),
      sendWithReceipt: vi
        .fn<
          (message: TransactionalEmail) => Promise<{ status: 'accepted'; providerEmailId: string }>
        >()
        .mockResolvedValue({ status: 'accepted', providerEmailId: 're_123' }),
    };
    const db = {
      emailOutbox: {
        platformEmailOutbox: workerRows,
        resendWebhookReceipt: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        organisation: { findMany: vi.fn().mockResolvedValue([]) },
      },
      admin: { platformEmailOutbox: { updateMany: providerUpdate } },
      tenant: {},
    } as unknown as Database;
    const worker = createEmailOutboxDispatcher({
      db,
      fieldKey: KEY,
      sender,
      logger,
      clock: () => NOW,
    });

    await expect(worker.runOnce()).resolves.toBe(1);
    expect(sender.sendWithReceipt).toHaveBeenCalledOnce();
    const message = sender.sendWithReceipt.mock.calls[0]?.[0];
    expect(message?.to).toBe('staff@synthetic.invalid');
    expect(message?.text).toContain('https://synthetic.invalid/invite#token=secret');
    expect(stored).toMatchObject({ status: 'accepted', providerEmailId: 're_123', attempts: 1 });
    expect(providerUpdate).toHaveBeenCalledOnce();
  });

  it('clears a portal code only after a definite rejection', async () => {
    let stored: Record<string, unknown> = {};
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      await Promise.resolve();
      stored = { id: 'outbox-2', ...data, attempts: 0 };
      return { id: 'outbox-2' };
    });
    const previousSend = new Date('2026-12-13T11:10:00.000Z');
    await enqueuePortalCodeEmail({ emailOutbox: { create } } as never, KEY, {
      orgId: ORG,
      accountId: ACCOUNT,
      email: 'student@synthetic.invalid',
      code: '123456',
      expiresAt: new Date(NOW.getTime() + 10 * 60_000),
      previousCodeSentAt: [previousSend],
    });
    const tenantRows = {
      findMany: vi.fn().mockResolvedValue([{ id: 'outbox-2', attempts: 0 }]),
      findUnique: vi.fn().mockImplementation(() =>
        Promise.resolve({
          id: 'outbox-2',
          payloadSealed: stored.payloadSealed,
          claimId: stored.claimId,
        }),
      ),
      updateMany: vi
        .fn()
        .mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
          await Promise.resolve();
          stored = { ...stored, ...data };
          return { count: 1 };
        }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    };
    const restoreCode = vi.fn().mockResolvedValue({ count: 1 });
    const sender = {
      send: vi.fn().mockResolvedValue('rejected'),
      sendWithReceipt: vi.fn().mockResolvedValue({ status: 'rejected' }),
    };
    const organisations = { findMany: vi.fn().mockResolvedValue([{ id: ORG }]) };
    const db = {
      emailOutbox: {
        platformEmailOutbox: {
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          findMany: vi.fn().mockResolvedValue([]),
        },
        resendWebhookReceipt: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        organisation: organisations,
      },
      admin: { platformEmailOutbox: { updateMany: vi.fn() } },
      tenant: {
        emailOutbox: tenantRows,
        portalAccount: {
          updateMany: restoreCode,
          findUnique: vi.fn().mockResolvedValue({ codeHash: hashOneTimeCode(ACCOUNT, '123456') }),
        },
        $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
          work({
            emailOutbox: tenantRows,
            portalAccount: {
              updateMany: restoreCode,
              findUnique: vi
                .fn()
                .mockResolvedValue({ codeHash: hashOneTimeCode(ACCOUNT, '123456') }),
            },
          }),
      },
    } as unknown as Database;
    const worker = createEmailOutboxDispatcher({
      db,
      fieldKey: KEY,
      sender,
      logger,
      clock: () => NOW,
    });

    await expect(worker.runOnce()).resolves.toBe(1);
    expect(stored.status).toBe('failed');
    expect(restoreCode).toHaveBeenCalledWith({
      where: {
        id: ACCOUNT,
        codeHash: hashOneTimeCode(ACCOUNT, '123456'),
        codeExpiresAt: new Date(NOW.getTime() + 10 * 60_000),
      },
      data: {
        codeHash: null,
        codeExpiresAt: null,
        codeAttemptCount: 0,
        codeSentAt: [previousSend],
      },
    });
  });
});
