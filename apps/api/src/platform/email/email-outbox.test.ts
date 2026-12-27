import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { deriveFieldKey } from '../field-encryption';
import { enqueuePortalCodeEmail, openTenantEmail } from './email-outbox';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const KEY = deriveFieldKey(randomBytes(32));
const SENT_AT = new Date('2026-12-12T10:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-12T10:10:00.000Z');

describe('encrypted email outbox payloads', () => {
  it('seals portal codes and rejected-send recovery data before persistence', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'outbox-1' });
    await enqueuePortalCodeEmail({ emailOutbox: { create } } as never, KEY, {
      orgId: ORG,
      accountId: ACCOUNT,
      email: 'student@synthetic.invalid',
      code: '123456',
      expiresAt: EXPIRES_AT,
      previousCodeSentAt: [SENT_AT],
    });

    const stored = create.mock.calls[0]?.[0] as
      { data: { orgId: string; payloadSealed: string; status: string } } | undefined;
    expect(stored?.data).toMatchObject({ orgId: ORG, status: 'queued' });
    expect(stored?.data.payloadSealed).not.toContain('student@synthetic.invalid');
    expect(stored?.data.payloadSealed).not.toContain('123456');
    const opened = openTenantEmail(KEY, ORG, stored?.data.payloadSealed ?? '');
    expect(opened.to).toBe('student@synthetic.invalid');
    expect(opened.text).toContain('123456');
    expect(opened.rejectionCleanup).toMatchObject({
      accountId: ACCOUNT,
      expiresAt: EXPIRES_AT.toISOString(),
      previousCodeSentAt: [SENT_AT.toISOString()],
    });
  });

  it('binds a sealed payload to its organisation', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'outbox-1' });
    await enqueuePortalCodeEmail({ emailOutbox: { create } } as never, KEY, {
      orgId: ORG,
      accountId: ACCOUNT,
      email: 'student@synthetic.invalid',
      code: '987654',
      expiresAt: EXPIRES_AT,
      previousCodeSentAt: [],
    });
    const sealed = (create.mock.calls[0]?.[0] as { data: { payloadSealed: string } }).data
      .payloadSealed;
    expect(() => openTenantEmail(KEY, 'cccccccccccccccccccccccc', sealed)).toThrow();
  });
});
