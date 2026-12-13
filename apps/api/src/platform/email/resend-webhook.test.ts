import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../db/admin-client';
import { reconcileDelivery, verifyResendWebhookSignature } from './resend-webhook';

const KEY = Buffer.from('synthetic webhook signing key');
const SECRET = `whsec_${KEY.toString('base64')}`;
const NOW = new Date('2026-12-13T12:00:00.000Z');
const ID = 'evt_synthetic';
const BODY = Buffer.from('{"type":"email.delivered","data":{"email_id":"re_synthetic"}}');

function headers(body = BODY, timestamp = Math.floor(NOW.getTime() / 1000)) {
  const time = String(timestamp);
  const signature = createHmac('sha256', KEY)
    .update(`${ID}.${time}.`)
    .update(body)
    .digest('base64');
  const values: Record<string, string> = {
    'svix-id': ID,
    'svix-timestamp': time,
    'svix-signature': `v1,${signature}`,
  };
  return (name: string) => values[name];
}

describe('Resend webhook signature verification', () => {
  it('checks the raw body with Svix HMAC and timestamp', () => {
    expect(verifyResendWebhookSignature(SECRET, BODY, headers(), NOW)).toBe(true);
    expect(
      verifyResendWebhookSignature(SECRET, Buffer.from(`${BODY.toString()} `), headers(), NOW),
    ).toBe(false);
    expect(verifyResendWebhookSignature(SECRET, BODY, headers(BODY, 1), NOW)).toBe(false);
  });

  it('rejects missing or malformed signing headers and secrets', () => {
    expect(verifyResendWebhookSignature(SECRET, BODY, () => undefined, NOW)).toBe(false);
    expect(verifyResendWebhookSignature('not-a-resend-secret', BODY, headers(), NOW)).toBe(false);
  });
});

describe('Resend delivery reconciliation', () => {
  it('advances a tenant notification and clears any in-flight lease', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
      platformEmailOutbox: { findFirst: vi.fn().mockResolvedValue(null) },
      emailOutbox: {
        findFirst: vi.fn().mockResolvedValue({ id: 'row-1', orgId: 'org-1', status: 'accepted' }),
        updateMany,
      },
    } as unknown as AdminTransaction;
    await reconcileDelivery(db, 're_synthetic', 'delivered');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'row-1', orgId: 'org-1', status: 'accepted' },
      data: { status: 'delivered', lastFailureCode: null, claimId: null, claimedUntil: null },
    });
  });

  it('does not let a delayed event move a final delivery status backwards', async () => {
    const updateMany = vi.fn();
    const db = {
      platformEmailOutbox: {
        findFirst: vi.fn().mockResolvedValue({ id: 'row-1', status: 'delivered' }),
        updateMany,
      },
      emailOutbox: { findFirst: vi.fn(), updateMany: vi.fn() },
    } as unknown as AdminTransaction;
    await reconcileDelivery(db, 're_synthetic', 'delayed');
    expect(updateMany).not.toHaveBeenCalled();
  });
});
