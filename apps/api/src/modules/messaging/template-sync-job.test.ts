import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { fakeJobRun } from '../../test/fake-job-context';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import { createFakeWhatsAppGateway } from './fake-whatsapp-gateway';
import { whatsAppTemplateSyncJob } from './template-sync-job';
import { deriveWhatsAppTokenKey, sealAccessToken } from './whatsapp-token';

const CHANNEL = '777777777777777777777777';
const WABA = '300000000000003';
const NOW = new Date('2026-12-09T06:00:00.000Z');

function setUp(channel: Record<string, unknown> | null = {}) {
  const gateway = createFakeWhatsAppGateway();
  const tokenKey = deriveWhatsAppTokenKey(randomBytes(32));
  const fake = flexibleFakeDatabase();
  fake.tenant.channelAccount?.findUnique?.mockResolvedValue(
    channel === null
      ? null
      : {
          id: CHANNEL,
          wabaId: WABA,
          status: 'connected',
          tokenSealed: sealAccessToken(tokenKey, 'fake-token-fake-code-synthetic', ORG),
          ...channel,
        },
  );
  const job = whatsAppTemplateSyncJob({
    setup: {
      mode: 'fake',
      gateway,
      appSecret: 'synthetic-app-secret-0000',
      verifyToken: 'synthetic-verify-token-0000',
      tokenKey,
      callbackOrigin: 'https://api.synthetic.invalid',
      redirectUri: 'https://web.synthetic.invalid/settings/whatsapp/callback',
    },
  });
  return {
    fake,
    gateway,
    ...fakeJobRun(job, fake, { payload: { channelAccountId: CHANNEL }, now: NOW }),
  };
}

describe('whatsapp.template_sync', () => {
  it('upserts each template Meta lists, with its body and variable count, by account, name and language', async () => {
    const { fake, completeIn, run } = setUp();
    await run();
    const upserts = (fake.tenant.messageTemplate?.upsert?.mock.calls ?? []).map(
      (call: unknown[]) => call[0] as { where: unknown; create: Record<string, unknown> },
    );
    expect(upserts).toHaveLength(2);
    expect(upserts[0]?.where).toEqual({
      orgId_wabaId_name_language: {
        orgId: ORG,
        wabaId: WABA,
        name: 'synthetic_follow_up',
        language: 'en_US',
      },
    });
    expect(upserts[0]?.create).toMatchObject({
      orgId: ORG,
      status: 'approved',
      parameterCount: 1,
      syncedAt: NOW,
    });
    expect(completeIn).toHaveBeenCalledOnce();
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.template_sync']);
  });

  it('stores the kinds of banned wording found in each body, and none for a clean body', async () => {
    const { fake, gateway, run } = setUp();
    vi.spyOn(gateway, 'listTemplates').mockResolvedValue([
      {
        name: 'synthetic_offer',
        language: 'en_US',
        category: 'marketing',
        status: 'approved',
        bodyText: 'Enrol by Friday and get a free laptop. Your visa is guaranteed.',
        parameterCount: 0,
      },
      {
        name: 'synthetic_clean',
        language: 'en_US',
        category: 'utility',
        status: 'approved',
        bodyText: 'Hello {{1}}, your counsellor will call you.',
        parameterCount: 1,
      },
      {
        name: 'synthetic_no_body',
        language: 'en_US',
        category: 'utility',
        status: 'approved',
        bodyText: null,
        parameterCount: 0,
      },
    ]);
    await run();
    const warnings = (fake.tenant.messageTemplate?.upsert?.mock.calls ?? []).map(
      (call: unknown[]) =>
        (call[0] as { update: { wordingWarning: string[] } }).update.wordingWarning,
    );
    expect(warnings).toEqual([['promised_outcome', 'inducement'], [], []]);
  });

  it('removes this account’s templates Meta no longer lists', async () => {
    const { fake, run } = setUp();
    await run();
    expect(fake.tenant.messageTemplate?.deleteMany).toHaveBeenCalledWith({
      where: { wabaId: WABA, syncedAt: { lt: NOW } },
    });
  });

  it('retries when Meta cannot be reached', async () => {
    const { gateway, run } = setUp();
    gateway.failNext('meta_unreachable');
    await expect(run()).rejects.toMatchObject({ code: 'meta_unreachable', retry: true });
  });

  it('ends without retry when Meta refuses', async () => {
    const { fake, gateway, run } = setUp();
    gateway.failNext('meta_refused');
    await expect(run()).rejects.toMatchObject({ code: 'meta_refused', retry: false });
    expect(fake.tenant.messageTemplate?.upsert).not.toHaveBeenCalled();
  });

  it('ends without retry for a disconnected number', async () => {
    const { run } = setUp({ status: 'disconnected' });
    await expect(run()).rejects.toMatchObject({ code: 'number_disconnected', retry: false });
  });

  it('ends without retry when the number is gone', async () => {
    const { run } = setUp(null);
    await expect(run()).rejects.toMatchObject({ code: 'channel_account_missing', retry: false });
  });
});
