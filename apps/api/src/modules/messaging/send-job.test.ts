import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fakeJobRun } from '../../test/fake-job-context';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import { createFakeWhatsAppGateway } from './fake-whatsapp-gateway';
import { whatsAppSendJob } from './send-job';
import type { WhatsAppSetup } from './whatsapp-setup';
import { deriveWhatsAppTokenKey, sealAccessToken } from './whatsapp-token';

const MESSAGE = '555555555555555555555555';
const CONVERSATION = '666666666666666666666666';
const CHANNEL = '777777777777777777777777';
const WA_ID = '0009800000001';
const NOW = new Date('2026-12-09T06:00:00.000Z');
const QUEUED_AT = new Date('2026-12-08T06:00:00.000Z');
const SUSPENSION_EVENT = '888888888888888888888888';

interface Options {
  attempt?: number;
  deliveryState?: string;
  channelStatus?: string;
  message?: Record<string, unknown>;
  off?: boolean;
}

function setUp(options: Options = {}) {
  const gateway = createFakeWhatsAppGateway();
  const tokenKey = deriveWhatsAppTokenKey(randomBytes(32));
  const setup: WhatsAppSetup = options.off
    ? { mode: 'off' }
    : {
        mode: 'fake',
        gateway,
        appSecret: 'synthetic-app-secret-0000',
        verifyToken: 'synthetic-verify-token-0000',
        tokenKey,
        callbackOrigin: 'https://api.synthetic.invalid',
        redirectUri: 'https://web.synthetic.invalid/settings/whatsapp/callback',
      };
  const fake = flexibleFakeDatabase();
  fake.tenant.message?.findUnique?.mockResolvedValue({
    id: MESSAGE,
    conversationId: CONVERSATION,
    direction: 'outbound',
    type: 'text',
    text: 'Synthetic reply',
    templateName: null,
    templateLanguage: null,
    templateParameters: [],
    deliveryState: options.deliveryState ?? 'queued',
    sentAt: QUEUED_AT,
    ...options.message,
  });
  fake.tenant.conversation?.findUniqueOrThrow?.mockResolvedValue({
    channelAccountId: CHANNEL,
    contactWaId: WA_ID,
  });
  fake.tenant.channelAccount?.findUniqueOrThrow?.mockResolvedValue({
    status: options.channelStatus ?? 'connected',
    tokenSealed: sealAccessToken(tokenKey, 'fake-token-fake-code-synthetic', ORG),
    phoneNumberId: '100000000000001',
  });
  const job = whatsAppSendJob({ setup });
  return {
    fake,
    gateway,
    ...fakeJobRun(job, fake, {
      payload: { messageId: MESSAGE },
      now: NOW,
      ...(options.attempt ? { attempt: options.attempt } : {}),
    }),
  };
}

function messageUpdate(fake: ReturnType<typeof setUp>['fake']) {
  return fake.tenant.message?.updateMany?.mock.calls[0]?.[0] as {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  };
}

describe('whatsapp.send', () => {
  it('sends the text and records Meta’s ID as sent, only while still queued', async () => {
    const { fake, gateway, completeIn, run } = setUp();
    await run();
    expect(gateway.sent).toEqual([
      { phoneNumberId: '100000000000001', to: WA_ID, text: 'Synthetic reply' },
    ]);
    expect(messageUpdate(fake)).toEqual({
      where: { id: MESSAGE, deliveryState: 'queued' },
      data: { metaMessageId: 'wamid.fake.1', deliveryState: 'sent', deliveryUpdatedAt: NOW },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.sent']);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('sends a template with its variables', async () => {
    const { gateway, run } = setUp({
      message: {
        type: 'template',
        templateName: 'synthetic_follow_up',
        templateLanguage: 'en_US',
        templateParameters: ['Synthetic'],
      },
    });
    await run();
    expect(gateway.sent).toEqual([
      {
        phoneNumberId: '100000000000001',
        to: WA_ID,
        templateName: 'synthetic_follow_up',
        parameters: ['Synthetic'],
      },
    ]);
  });

  it('records Meta’s refusal as failed, with its code, and ends the job', async () => {
    const { fake, gateway, completeIn, run } = setUp();
    gateway.failNext('meta_refused');
    await run();
    expect(messageUpdate(fake).data).toMatchObject({
      deliveryState: 'failed',
      sendFailureCode: 'meta_refused',
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.send_failed']);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('records an unreachable Meta as failed and does not retry, so nothing is sent twice', async () => {
    const { fake, gateway, run } = setUp();
    gateway.failNext('meta_unreachable');
    await expect(run()).resolves.toBeUndefined();
    expect(messageUpdate(fake).data).toMatchObject({ sendFailureCode: 'meta_unreachable' });
  });

  it('marks a second attempt as interrupted without calling Meta again', async () => {
    const { fake, gateway, run } = setUp({ attempt: 2 });
    await run();
    expect(gateway.sent).toEqual([]);
    expect(messageUpdate(fake).data).toMatchObject({ sendFailureCode: 'send_interrupted' });
  });

  it.each([
    ['a disconnected number', { channelStatus: 'disconnected' }],
    ['WhatsApp switched off on the server', { off: true }],
  ])('fails as number_disconnected for %s', async (_label, options) => {
    const { fake, gateway, run } = setUp(options);
    await run();
    expect(gateway.sent).toEqual([]);
    expect(messageUpdate(fake).data).toMatchObject({ sendFailureCode: 'number_disconnected' });
  });

  it('does nothing for a message an earlier run already recorded', async () => {
    const { fake, gateway, completeIn, run } = setUp({ deliveryState: 'sent' });
    await run();
    expect(gateway.sent).toEqual([]);
    expect(fake.tenant.message?.updateMany).not.toHaveBeenCalled();
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('logs IDs and codes, never the text or the number', async () => {
    const { logger, run } = setUp();
    await run();
    const logged = JSON.stringify(logger.info.mock.calls);
    expect(logged).not.toContain('Synthetic reply');
    expect(logged).not.toContain(WA_ID);
  });
});

describe('whatsapp.send after a suspension', () => {
  it('looks for a suspension recorded since the message was queued', async () => {
    const { fake, run } = setUp();
    await run();
    expect(fake.tenant.auditEvent?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { action: 'tenant.suspend', occurredAt: { gte: QUEUED_AT } },
      }),
    );
  });

  it('holds a send queued before a suspension, without calling Meta', async () => {
    const { fake, gateway, completeIn, run } = setUp();
    fake.tenant.auditEvent?.findFirst?.mockResolvedValue({ id: SUSPENSION_EVENT });
    await run();
    expect(gateway.sent).toEqual([]);
    expect(messageUpdate(fake)).toEqual({
      where: { id: MESSAGE, deliveryState: 'queued' },
      data: { deliveryState: 'held', deliveryUpdatedAt: NOW },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.held']);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('sends when no suspension was recorded since it was queued', async () => {
    const { gateway, run } = setUp();
    await run();
    expect(gateway.sent).toHaveLength(1);
  });
});
