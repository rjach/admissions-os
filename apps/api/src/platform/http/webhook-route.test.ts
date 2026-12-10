import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { appWith, fakeDatabase, FROM_WEB_APP } from '../../test/fake-app';
import { currentContext } from '../context';
import { SYSTEM_ACTOR_ID } from '../audit/audit';
import { tenantRoute } from './route';
import {
  signedAccountWebhookRoute,
  signedWebhookRoute,
  webhookHandshakeRoute,
  type SignedAccountWebhookContext,
  type SignedWebhookContext,
} from './webhook-route';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SECRET = 'synthetic-webhook-secret-0000';
const BODY_LIMIT = 64;

function sign(body: string): string {
  return createHmac('sha256', SECRET).update(body).digest('hex');
}

function setUp(status: 'active' | 'suspended' | null = 'active') {
  const fake = fakeDatabase();
  fake.global.organisation.findUnique?.mockResolvedValue(status ? { id: ORG, status } : null);
  const seen: { context: SignedWebhookContext; orgInContext: string | undefined }[] = [];
  const route = signedWebhookRoute({
    url: '/webhooks/synthetic/:organisationId',
    bodyLimitBytes: BODY_LIMIT,
    rateLimit: { max: 100, timeWindow: '1 minute' },
    verifySignature: (rawBody, header) =>
      header('x-synthetic-signature') === sign(rawBody.toString('utf8')),
    output: z.object({ received: z.literal(true) }),
    dropped: { received: true },
    handler: (context) => {
      seen.push({ context, orgInContext: currentContext()?.actor?.orgId });
      return Promise.resolve({ received: true as const });
    },
  });
  return { fake, seen, route };
}

async function post(
  route: ReturnType<typeof setUp>['route'],
  fake: ReturnType<typeof setUp>['fake'],
  options: {
    body?: string;
    signature?: string;
    url?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const body = options.body ?? '{"synthetic":true}';
  const app = await appWith([route], null, fake.db);
  return app.inject({
    method: 'POST',
    url: options.url ?? `/api/webhooks/synthetic/${ORG}`,
    payload: body,
    headers: {
      'content-type': 'application/json',
      'x-synthetic-signature': options.signature ?? sign(body),
      ...options.headers,
    },
  });
}

describe('signed webhook routes', () => {
  it('runs a signed request in the organisation’s context as the system, with no Origin', async () => {
    const { fake, seen, route } = setUp();
    const response = await post(route, fake);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.orgInContext).toBe(ORG);
    expect(seen[0]?.context.actor).toMatchObject({ orgId: ORG, userId: SYSTEM_ACTOR_ID });
    expect(fake.tenant.$transaction).toHaveBeenCalledTimes(1);
  });

  it('gives the handler the exact bytes received, unparsed', async () => {
    const { fake, seen, route } = setUp();
    const body = '{ "spaced" :  1 }';
    await post(route, fake, { body });
    expect(seen[0]?.context.rawBody.toString('utf8')).toBe(body);
  });

  it('refuses a wrong signature before looking anything up', async () => {
    const { fake, seen, route } = setUp();
    const response = await post(route, fake, { signature: sign('other body') });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
    expect(seen).toHaveLength(0);
    expect(fake.global.organisation.findUnique).not.toHaveBeenCalled();
  });

  it('refuses a request with no signature', async () => {
    const { fake, seen, route } = setUp();
    const app = await appWith([route], null, fake.db);
    const response = await app.inject({
      method: 'POST',
      url: `/api/webhooks/synthetic/${ORG}`,
      payload: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it('answers 200 and runs nothing when the organisation does not exist', async () => {
    const { fake, seen, route } = setUp(null);
    const response = await post(route, fake);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
    expect(seen).toHaveLength(0);
    expect(fake.tenant.$transaction).not.toHaveBeenCalled();
  });

  // Founder, 10 December 2026: a suspended organisation's events are stored and
  // processed after a restore. The handler stores and queues; the job waits.
  it('runs for a suspended organisation, in its context as the system', async () => {
    const { fake, seen, route } = setUp('suspended');
    const response = await post(route, fake);
    expect(response.statusCode).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.orgInContext).toBe(ORG);
    expect(fake.tenant.$transaction).toHaveBeenCalledTimes(1);
  });

  it('answers 200 and looks nothing up for a path that is not an organisation ID', async () => {
    const { fake, seen, route } = setUp();
    const response = await post(route, fake, { url: '/api/webhooks/synthetic/not-an-id' });
    expect(response.statusCode).toBe(200);
    expect(seen).toHaveLength(0);
    expect(fake.global.organisation.findUnique).not.toHaveBeenCalled();
  });

  it('refuses a body over the cap without running the handler', async () => {
    const { fake, seen, route } = setUp();
    const response = await post(route, fake, { body: `{"x":"${'y'.repeat(BODY_LIMIT)}"}` });
    expect(response.statusCode).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it('still applies the origin check to every other route', async () => {
    const { fake, route } = setUp();
    const other = tenantRoute({
      method: 'POST',
      url: '/synthetic-change',
      action: 'organisation.read',
      output: z.object({ ok: z.boolean() }),
      audit: { action: 'synthetic.change', resource: () => ({ type: 'x', id: 'x' }) },
      handler: vi.fn(() => Promise.resolve({ ok: true })),
    });
    const app = await appWith([route, other], null, fake.db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/synthetic-change',
      payload: {},
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    const fromWeb = await app.inject({
      method: 'POST',
      url: '/api/synthetic-change',
      payload: {},
      headers: FROM_WEB_APP,
    });
    expect(fromWeb.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });
});

describe('signed account webhook routes (organisation named in the signed body)', () => {
  function setUpAccount(status: 'active' | 'suspended' | null = 'active') {
    const fake = fakeDatabase();
    fake.global.organisation.findUnique?.mockResolvedValue(status ? { id: ORG, status } : null);
    const seen: { context: SignedAccountWebhookContext; orgInContext: string | undefined }[] = [];
    const organisationIn = vi.fn((rawBody: Buffer) => {
      const parsed = JSON.parse(rawBody.toString('utf8')) as { org?: unknown };
      return typeof parsed.org === 'string' ? parsed.org : null;
    });
    const route = signedAccountWebhookRoute({
      url: '/webhooks/synthetic-billing',
      bodyLimitBytes: BODY_LIMIT,
      rateLimit: { max: 100, timeWindow: '1 minute' },
      verifySignature: (rawBody, header) =>
        header('x-synthetic-signature') === sign(rawBody.toString('utf8')),
      organisationIn,
      output: z.object({ received: z.literal(true) }),
      dropped: { received: true },
      handler: (context) => {
        seen.push({ context, orgInContext: currentContext()?.actor?.orgId });
        return Promise.resolve({ received: true as const });
      },
    });
    return { fake, seen, route, organisationIn };
  }

  async function postAccount(
    setUp: ReturnType<typeof setUpAccount>,
    options: { body?: string; signature?: string } = {},
  ) {
    const body = options.body ?? JSON.stringify({ org: ORG });
    const app = await appWith([setUp.route], null, setUp.fake.db);
    return app.inject({
      method: 'POST',
      url: '/api/webhooks/synthetic-billing',
      payload: body,
      headers: {
        'content-type': 'application/json',
        'x-synthetic-signature': options.signature ?? sign(body),
        'x-synthetic-id': 'evt-1',
      },
    });
  }

  it('runs a signed request in the organisation the body names, as the system', async () => {
    const setUp = setUpAccount();
    const response = await postAccount(setUp);
    expect(response.statusCode).toBe(200);
    expect(setUp.seen[0]?.orgInContext).toBe(ORG);
    expect(setUp.seen[0]?.context.actor).toMatchObject({ orgId: ORG, userId: SYSTEM_ACTOR_ID });
    expect(setUp.seen[0]?.context.header('x-synthetic-id')).toBe('evt-1');
  });

  it('runs for a suspended organisation, which must still be able to pay', async () => {
    const setUp = setUpAccount('suspended');
    const response = await postAccount(setUp);
    expect(response.statusCode).toBe(200);
    expect(setUp.seen).toHaveLength(1);
  });

  it('refuses a wrong signature before reading the body', async () => {
    const setUp = setUpAccount();
    const response = await postAccount(setUp, { signature: sign('other') });
    expect(response.statusCode).toBe(401);
    expect(setUp.organisationIn).not.toHaveBeenCalled();
    expect(setUp.fake.global.organisation.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['names no organisation', JSON.stringify({ other: true })],
    ['names something that is not an ID', JSON.stringify({ org: 'not-an-id' })],
  ])('answers 200 and runs nothing when the body %s', async (_label, body) => {
    const setUp = setUpAccount();
    const response = await postAccount(setUp, { body });
    expect(response.statusCode).toBe(200);
    expect(setUp.seen).toHaveLength(0);
    expect(setUp.fake.global.organisation.findUnique).not.toHaveBeenCalled();
  });

  it('answers 200 and runs nothing for an organisation that does not exist', async () => {
    const setUp = setUpAccount(null);
    const response = await postAccount(setUp);
    expect(response.statusCode).toBe(200);
    expect(setUp.seen).toHaveLength(0);
    expect(setUp.fake.tenant.$transaction).not.toHaveBeenCalled();
  });

  it('refuses at start-up a path that names an organisation', () => {
    expect(() =>
      signedAccountWebhookRoute({
        url: '/webhooks/synthetic/:organisationId',
        bodyLimitBytes: BODY_LIMIT,
        rateLimit: { max: 1, timeWindow: '1 minute' },
        verifySignature: () => true,
        organisationIn: () => null,
        output: z.object({}),
        dropped: {},
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/names the organisation in the signed body/);
  });
});

describe('webhook path ownership', () => {
  it('refuses at start-up a webhook route outside /webhooks/', () => {
    expect(() =>
      signedWebhookRoute({
        url: '/synthetic/:organisationId',
        bodyLimitBytes: BODY_LIMIT,
        rateLimit: { max: 1, timeWindow: '1 minute' },
        verifySignature: () => true,
        output: z.object({}),
        dropped: {},
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/must live under \/webhooks\//);
  });

  it('refuses at start-up a webhook route that does not name the organisation', () => {
    expect(() =>
      signedWebhookRoute({
        url: '/webhooks/synthetic',
        bodyLimitBytes: BODY_LIMIT,
        rateLimit: { max: 1, timeWindow: '1 minute' },
        verifySignature: () => true,
        output: z.object({}),
        dropped: {},
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/organisationId/);
  });

  it('refuses at start-up any other route under /webhooks/', async () => {
    const intruder = tenantRoute({
      method: 'POST',
      url: '/webhooks/intruder',
      action: 'organisation.read',
      output: z.object({}),
      audit: { action: 'x.y', resource: () => ({ type: 'x', id: 'x' }) },
      handler: () => Promise.resolve({}),
    });
    await expect(appWith([intruder], null, fakeDatabase().db)).rejects.toThrow(
      /only the webhook pipeline may use/,
    );
  });
});

describe('webhook handshakes', () => {
  it('answers through the handler with the parsed query', async () => {
    const route = webhookHandshakeRoute({
      url: '/webhooks/synthetic/:organisationId',
      input: { query: z.strictObject({ challenge: z.string().regex(/^\d+$/) }) },
      output: z.string(),
      rateLimit: { max: 10, timeWindow: '1 minute' },
      handler: ({ query }) => Promise.resolve(query.challenge),
    });
    const app = await appWith([route], null, fakeDatabase().db);
    const ok = await app.inject({
      method: 'GET',
      url: `/api/webhooks/synthetic/${ORG}?challenge=42`,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('42');
    const bad = await app.inject({
      method: 'GET',
      url: `/api/webhooks/synthetic/${ORG}?challenge=<script>`,
    });
    expect(bad.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(bad.body).not.toContain('<script>');
  });
});
