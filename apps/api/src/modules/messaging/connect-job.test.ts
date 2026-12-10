import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { runWithContext } from '../../platform/context';
import type { TenantDb } from '../../platform/db/database';
import { systemActor, type JobContext, type JobPayload } from '../../platform/jobs';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { BRANCH, ME, ORG } from '../../test/route-contract';
import { whatsAppConnectJob } from './connect-job';
import { createFakeWhatsAppGateway, fakeNumberForCode } from './fake-whatsapp-gateway';
import type { WhatsAppSetup } from './whatsapp-setup';
import { deriveWhatsAppTokenKey, openAccessToken, sealConnectCode } from './whatsapp-token';

const JOB = '444444444444444444444444';
const ATTEMPT = '999999999999999999999999';
const ACCOUNT = '121212121212121212121212';
const USER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const CODE = 'fake-code-synthetic';
const NOW = new Date('2026-12-09T06:00:00.000Z');

function setUp(options: { status?: string; attempt?: number } = {}) {
  const gateway = createFakeWhatsAppGateway();
  const setup: Extract<WhatsAppSetup, { mode: 'fake' | 'meta' }> = {
    mode: 'fake',
    gateway,
    appSecret: 'synthetic-app-secret-0000',
    verifyToken: 'synthetic-verify-token-0000',
    tokenKey: deriveWhatsAppTokenKey(randomBytes(32)),
    callbackOrigin: 'https://api.synthetic.invalid',
    redirectUri: 'https://web.synthetic.invalid/settings/whatsapp/callback',
  };
  const fake = flexibleFakeDatabase();
  fake.tenant.whatsAppConnectAttempt?.findUnique?.mockResolvedValue({
    id: ATTEMPT,
    status: options.status ?? 'queued',
    codeSealed: sealConnectCode(setup.tokenKey, CODE, ORG),
    branchId: BRANCH,
    startedByMemberId: ME,
    userId: USER,
  });
  fake.tenant.channelAccount?.upsert?.mockResolvedValue({ id: ACCOUNT });
  const completeIn = vi.fn(() => Promise.resolve());
  const context: JobContext<JobPayload<'attemptId'>> = {
    job: {
      id: JOB,
      kind: 'whatsapp.connect',
      orgId: ORG,
      attempt: options.attempt ?? 1,
      maxAttempts: 3,
    },
    payload: { attemptId: ATTEMPT },
    enqueuedByUserId: USER,
    actor: systemActor(ORG),
    db: fake.tenant as unknown as TenantDb,
    requestId: `job:${JOB}`,
    now: () => NOW,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    signal: new AbortController().signal,
    completeIn,
    holdLeaseIn: vi.fn(() => Promise.resolve()),
  };
  const job = whatsAppConnectJob({ setup });
  const run = () =>
    runWithContext({ requestId: context.requestId, actor: context.actor }, () =>
      job.run(context as JobContext<JobPayload<string>>),
    );
  return { fake, gateway, setup, context, completeIn, run };
}

function attemptUpdate(fake: ReturnType<typeof setUp>['fake']) {
  return (
    fake.tenant.whatsAppConnectAttempt?.update?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    }
  ).data;
}

describe('whatsapp.connect', () => {
  it('subscribes the WABA to this organisation’s callback and stores the number with a sealed token', async () => {
    const { fake, gateway, setup, completeIn, run } = setUp();
    await run();
    const number = fakeNumberForCode(CODE);
    expect(gateway.subscriptions).toEqual([
      {
        wabaId: number.wabaId,
        callbackUrl: `https://api.synthetic.invalid/api/webhooks/whatsapp/${ORG}`,
      },
    ]);
    const upsert = fake.tenant.channelAccount?.upsert?.mock.calls[0]?.[0] as {
      where: unknown;
      create: Record<string, unknown>;
    };
    expect(upsert.where).toEqual({
      orgId_phoneNumberId: { orgId: ORG, phoneNumberId: number.phoneNumberId },
    });
    expect(upsert.create).toMatchObject({
      branchId: BRANCH,
      status: 'connected',
      connectedByMemberId: ME,
    });
    const sealed = String(upsert.create.tokenSealed);
    expect(sealed).not.toContain(CODE);
    expect(openAccessToken(setup.tokenKey, sealed, ORG)).toBe(`fake-token-${CODE}`);
    expect(attemptUpdate(fake)).toEqual({
      status: 'connected',
      connectedCount: 1,
      codeSealed: { unset: true },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.connect']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('retries when Meta cannot be reached before the code is exchanged', async () => {
    const { fake, gateway, run } = setUp({ attempt: 1 });
    gateway.failNext('meta_unreachable');
    await expect(run()).rejects.toMatchObject({ code: 'meta_unreachable', retry: true });
    expect(fake.tenant.whatsAppConnectAttempt?.update).not.toHaveBeenCalled();
  });

  it('ends the attempt as failed when Meta stays unreachable on the last try', async () => {
    const { fake, gateway, run } = setUp({ attempt: 3 });
    gateway.failNext('meta_unreachable');
    await run();
    expect(attemptUpdate(fake)).toMatchObject({ status: 'failed', errorCode: 'meta_unreachable' });
  });

  it('ends the attempt as failed, with the code cleared, when Meta refuses the code', async () => {
    const { fake, gateway, run } = setUp();
    gateway.failNext('meta_refused');
    await run();
    expect(attemptUpdate(fake)).toEqual({
      status: 'failed',
      errorCode: 'meta_refused',
      codeSealed: { unset: true },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.connect_failed']);
    expect(fake.tenant.channelAccount?.upsert).not.toHaveBeenCalled();
  });

  it('does not retry a failure after the code was used', async () => {
    const { fake, gateway, run } = setUp();
    const listNumbers = gateway.listNumbers.bind(gateway);
    vi.spyOn(gateway, 'listNumbers').mockImplementation((token) => {
      gateway.failNext('meta_unreachable');
      return listNumbers(token);
    });
    await run();
    expect(attemptUpdate(fake)).toMatchObject({ status: 'failed', errorCode: 'meta_unreachable' });
  });

  it('ends the attempt as failed when the token can see no number', async () => {
    const { fake, gateway, run } = setUp();
    vi.spyOn(gateway, 'listNumbers').mockResolvedValue([]);
    await run();
    expect(attemptUpdate(fake)).toMatchObject({ status: 'failed', errorCode: 'no_numbers' });
  });

  it('does nothing for an attempt already finished', async () => {
    const { fake, gateway, completeIn, run } = setUp({ status: 'connected' });
    const exchange = vi.spyOn(gateway, 'exchangeCode');
    await run();
    expect(exchange).not.toHaveBeenCalled();
    expect(fake.tenant.whatsAppConnectAttempt?.update).not.toHaveBeenCalled();
    expect(completeIn).toHaveBeenCalledTimes(1);
  });
});
