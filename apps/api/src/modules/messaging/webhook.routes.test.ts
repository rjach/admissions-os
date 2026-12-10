import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey } from '../../platform/field-encryption';
import { appWith } from '../../test/fake-app';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import { syntheticDelivery, SYNTHETIC_NUMBER_ID } from '../../test/synthetic-whatsapp';
import { createFakeWhatsAppGateway } from './fake-whatsapp-gateway';
import { messagingRoutes, type WhatsAppSetup } from './index';
import { signLikeMeta } from './meta-signature';
import { deriveWhatsAppTokenKey } from './whatsapp-token';

const APP_SECRET = 'synthetic-app-secret-0000';
const VERIFY_TOKEN = 'synthetic-verify-token-0000';
const CHANNEL = '777777777777777777777777';
const EVENT = '666666666666666666666666';
const NOW = new Date('2026-12-09T06:00:00.000Z');

const ON: WhatsAppSetup = {
  mode: 'fake',
  gateway: createFakeWhatsAppGateway(),
  appSecret: APP_SECRET,
  verifyToken: VERIFY_TOKEN,
  tokenKey: deriveWhatsAppTokenKey(randomBytes(32)),
  callbackOrigin: 'http://localhost:4000',
  redirectUri: 'http://localhost:5173/settings/whatsapp/callback',
};

function setUp(setup: WhatsAppSetup = ON, status: 'active' | 'suspended' = 'active') {
  const fake = flexibleFakeDatabase();
  fake.directory.organisation.findUnique?.mockResolvedValue({ id: ORG, status });
  fake.tenant.whatsAppWebhookEvent?.create?.mockResolvedValue({ id: EVENT });
  fake.tenant.job?.create?.mockResolvedValue({ id: 'job-1' });
  const routes = messagingRoutes({
    setup,
    fieldKey: deriveFieldKey(randomBytes(32)),
    clock: () => NOW,
  });
  return { fake, app: appWith(routes, null, fake.db) };
}

async function deliver(setUpResult: ReturnType<typeof setUp>, body: unknown, signature?: string) {
  const raw = JSON.stringify(body);
  return (await setUpResult.app).inject({
    method: 'POST',
    url: `/api/webhooks/whatsapp/${ORG}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': signature ?? signLikeMeta(raw, APP_SECRET),
    },
  });
}

const handshake = (query: string, setup?: WhatsAppSetup) =>
  setUp(setup).app.then((app) =>
    app.inject({ method: 'GET', url: `/api/webhooks/whatsapp/${ORG}?${query}` }),
  );

describe('the WhatsApp webhook handshake', () => {
  it('echoes the challenge for the right verify token', async () => {
    const response = await handshake(
      `hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`,
    );
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('1158201444');
  });

  it('refuses a wrong verify token', async () => {
    const response = await handshake(
      'hub.mode=subscribe&hub.verify_token=synthetic-wrong-token&hub.challenge=1',
    );
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('refuses a challenge that is not plain characters, without echoing it', async () => {
    const response = await handshake(
      `hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=%3Cscript%3E`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('<script>');
  });

  it('answers unavailable when WhatsApp is off', async () => {
    const response = await handshake(
      `hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1`,
      { mode: 'off' },
    );
    expect(response.json()).toMatchObject({ error: { code: 'unavailable' } });
  });
});

describe('WhatsApp deliveries', () => {
  const delivery = syntheticDelivery({
    messages: [{ id: 'wamid.1', type: 'text', text: 'Synthetic hello' }],
  });

  it('stores a delivery for a connected number sealed, and queues the job with its ID only', async () => {
    const context = setUp();
    context.fake.tenant.channelAccount?.findMany?.mockResolvedValue([
      { id: CHANNEL, phoneNumberId: SYNTHETIC_NUMBER_ID },
    ]);
    const response = await deliver(context, delivery);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
    const stored = context.fake.tenant.whatsAppWebhookEvent?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(stored.data).toMatchObject({
      orgId: ORG,
      channelAccountId: CHANNEL,
      messageCount: 1,
      statusCount: 0,
    });
    expect(String(stored.data.batchSealed)).not.toContain('Synthetic hello');
    const queued = context.fake.tenant.job?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(queued.data).toMatchObject({ kind: 'whatsapp.inbound', payload: { eventId: EVENT } });
  });

  // Founder, 10 December 2026: stored as for an active organisation; the job waits for a restore.
  it('stores a suspended organisation’s delivery sealed and queues the inbound job', async () => {
    const context = setUp(ON, 'suspended');
    context.fake.tenant.channelAccount?.findMany?.mockResolvedValue([
      { id: CHANNEL, phoneNumberId: SYNTHETIC_NUMBER_ID },
    ]);
    const response = await deliver(context, delivery);
    expect(response.json()).toEqual({ received: true });
    const stored = context.fake.tenant.whatsAppWebhookEvent?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(stored.data).toMatchObject({ orgId: ORG, channelAccountId: CHANNEL });
    expect(String(stored.data.batchSealed)).not.toContain('Synthetic hello');
    const queued = context.fake.tenant.job?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(queued.data).toMatchObject({ kind: 'whatsapp.inbound', payload: { eventId: EVENT } });
  });

  it('only looks for connected numbers of this organisation', async () => {
    const context = setUp();
    await deliver(context, delivery);
    expect(context.fake.tenant.channelAccount?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { phoneNumberId: { in: [SYNTHETIC_NUMBER_ID] }, status: 'connected' },
      }),
    );
  });

  it('does not store or queue an exact replay of a signed delivery', async () => {
    const context = setUp();
    context.fake.tenant.channelAccount?.findMany?.mockResolvedValue([
      { id: CHANNEL, phoneNumberId: SYNTHETIC_NUMBER_ID },
    ]);
    context.fake.tenant.whatsAppWebhookEvent?.findUnique?.mockResolvedValue({ id: EVENT });

    const response = await deliver(context, delivery);

    expect(response.statusCode).toBe(200);
    expect(context.fake.tenant.whatsAppWebhookEvent?.create).not.toHaveBeenCalled();
    expect(context.fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('answers 200 and stores nothing for a number not connected here', async () => {
    const context = setUp();
    const response = await deliver(context, delivery);
    expect(response.statusCode).toBe(200);
    expect(context.fake.tenant.whatsAppWebhookEvent?.create).not.toHaveBeenCalled();
    expect(context.fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('answers 200 and stores nothing for a body it cannot read', async () => {
    const context = setUp();
    const response = await deliver(context, { something: 'else' });
    expect(response.statusCode).toBe(200);
    expect(context.fake.tenant.channelAccount?.findMany).not.toHaveBeenCalled();
  });

  it('refuses a delivery signed with another secret', async () => {
    const context = setUp();
    const response = await deliver(
      context,
      delivery,
      signLikeMeta(JSON.stringify(delivery), 'synthetic-other-secret-0000'),
    );
    expect(response.statusCode).toBe(401);
    expect(context.fake.tenant.channelAccount?.findMany).not.toHaveBeenCalled();
  });

  it('refuses every delivery when WhatsApp is off', async () => {
    const context = setUp({ mode: 'off' });
    const response = await deliver(context, delivery);
    expect(response.statusCode).toBe(401);
  });
});
