import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashToken } from '../../platform/auth/tokens';
import { deriveFieldKey } from '../../platform/field-encryption';
import { appWith, FROM_WEB_APP } from '../../test/fake-app';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  ACTOR_USER,
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { sessionBindingOf } from './connect.service';
import { createFakeWhatsAppGateway } from './fake-whatsapp-gateway';
import { messagingRoutes, type WhatsAppSetup } from './index';
import { deriveWhatsAppTokenKey } from './whatsapp-token';

const NOW = new Date('2026-12-09T06:00:00.000Z');
const SESSION = 'synthetic-session-token';
const STATE = 'synthetic-state';

function onSetup(): WhatsAppSetup {
  return {
    mode: 'fake',
    gateway: createFakeWhatsAppGateway(),
    appSecret: 'synthetic-app-secret-0000',
    verifyToken: 'synthetic-verify-token-0000',
    tokenKey: deriveWhatsAppTokenKey(randomBytes(32)),
    callbackOrigin: 'http://localhost:4000',
    redirectUri: 'http://localhost:5173/settings/whatsapp/callback',
  };
}

const routesWith = (setup: WhatsAppSetup = onSetup()) =>
  messagingRoutes({ setup, fieldKey: deriveFieldKey(randomBytes(32)), clock: () => NOW });

describeRouteContracts(routesWith(), [
  {
    name: 'GET /settings/whatsapp',
    method: 'GET',
    url: '/settings/whatsapp',
    action: 'whatsapp.read',
  },
  {
    name: 'POST /settings/whatsapp/connect',
    method: 'POST',
    url: '/settings/whatsapp/connect',
    action: 'whatsapp.manage',
    body: { branchId: BRANCH },
    invalid: { body: { branchId: SYNTHETIC.passportNumber }, echo: SYNTHETIC.passportNumber },
  },
  {
    name: 'POST /settings/whatsapp/connect/complete',
    method: 'POST',
    url: '/settings/whatsapp/connect/complete',
    action: 'whatsapp.manage',
    body: { code: 'fake-code-a', state: STATE },
    invalid: {
      body: { code: SYNTHETIC.passportNumber, state: STATE, extra: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST /settings/whatsapp/disconnect',
    method: 'POST',
    url: '/settings/whatsapp/disconnect',
    action: 'whatsapp.manage',
    body: { channelAccountId: RECORD },
    invalid: {
      body: { channelAccountId: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
]);

async function postWithSession(
  fake: Fake,
  url: string,
  body: Record<string, unknown>,
  options: { session?: string; setup?: WhatsAppSetup; userId?: string } = {},
) {
  const actor = { ...actorAs('owner'), ...(options.userId ? { userId: options.userId } : {}) };
  const app = await appWith(routesWith(options.setup), actor, fake.db);
  return app.inject({
    method: 'POST',
    url: `/api${url}`,
    headers: { ...FROM_WEB_APP, cookie: `aos_session=${options.session ?? SESSION}` },
    payload: body,
  });
}

function withBranch(fake: Fake): Fake {
  fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
  fake.tenant.whatsAppConnectAttempt?.create?.mockResolvedValue({ id: RECORD });
  return fake;
}

describe('starting a connection', () => {
  it('stores only the state’s hash, bound to the session, and returns the dialog URL', async () => {
    const fake = withBranch(fakeWithMember());
    const response = await postWithSession(fake, '/settings/whatsapp/connect', {
      branchId: BRANCH,
    });
    expect(response.statusCode, response.body).toBe(200);
    const { dialogUrl, attemptId, expiresAt } = response.json<{
      dialogUrl: string;
      attemptId: string;
      expiresAt: string;
    }>();
    const state = new URL(dialogUrl).searchParams.get('state') ?? '';
    const created = fake.tenant.whatsAppConnectAttempt?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(created.data).toMatchObject({
      stateHash: hashToken(state),
      sessionBinding: sessionBindingOf(SESSION),
      userId: ACTOR_USER,
      startedByMemberId: ME,
      branchId: BRANCH,
      status: 'started',
    });
    expect(JSON.stringify(created.data)).not.toContain(state);
    expect(attemptId).toBe(RECORD);
    expect(expiresAt).toBe('2026-12-09T06:10:00.000Z');
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.connect_start']);
  });

  it('answers unavailable when WhatsApp is off on this server', async () => {
    const fake = withBranch(fakeWithMember());
    const response = await postWithSession(
      fake,
      '/settings/whatsapp/connect',
      { branchId: BRANCH },
      { setup: { mode: 'off' } },
    );
    expect(response.json()).toMatchObject({ error: { code: 'unavailable' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses an office that is closed or not the organisation’s', async () => {
    const fake = fakeWithMember();
    const response = await postWithSession(fake, '/settings/whatsapp/connect', {
      branchId: BRANCH,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('completing a connection', () => {
  function withAttempt(overrides: Record<string, unknown> = {}): Fake {
    const fake = fakeWithMember();
    fake.tenant.whatsAppConnectAttempt?.findUnique?.mockResolvedValue({
      id: RECORD,
      userId: ACTOR_USER,
      sessionBinding: sessionBindingOf(SESSION),
      status: 'started',
      expiresAt: new Date(NOW.getTime() + 60_000),
      ...overrides,
    });
    fake.tenant.job?.create?.mockResolvedValue({ id: 'job' });
    return fake;
  }
  const complete = (fake: Fake, options: Parameters<typeof postWithSession>[3] = {}) =>
    postWithSession(
      fake,
      '/settings/whatsapp/connect/complete',
      { code: 'fake-code-a', state: STATE },
      options,
    );

  it('consumes the state, seals the code and queues the connect job', async () => {
    const fake = withAttempt();
    const response = await complete(fake);
    expect(response.json()).toEqual({ attemptId: RECORD, status: 'queued' });
    const lookup = fake.tenant.whatsAppConnectAttempt?.findUnique?.mock.calls[0]?.[0] as {
      where: { orgId_stateHash: { stateHash: string } };
    };
    expect(lookup.where.orgId_stateHash.stateHash).toBe(hashToken(STATE));
    const consumed = fake.tenant.whatsAppConnectAttempt?.updateMany?.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      data: { codeSealed: string; status: string };
    };
    expect(consumed.where).toEqual({ id: RECORD, status: 'started' });
    expect(consumed.data.status).toBe('queued');
    expect(consumed.data.codeSealed).not.toContain('fake-code-a');
    const queued = fake.tenant.job?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(queued.data).toMatchObject({ kind: 'whatsapp.connect', payload: { attemptId: RECORD } });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.connect_complete']);
  });

  it.each([
    ['already used', { status: 'queued' }],
    ['expired', { expiresAt: NOW }],
  ])('refuses a state that is %s', async (_label, overrides) => {
    const fake = withAttempt(overrides);
    const response = await complete(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('refuses a state another person started', async () => {
    const response = await complete(withAttempt(), { userId: 'abababababababababababab' });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses a state started in another session', async () => {
    const response = await complete(withAttempt(), { session: 'synthetic-other-session' });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses a second completion that lost the race to consume the state', async () => {
    const fake = withAttempt();
    fake.tenant.whatsAppConnectAttempt?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await complete(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });
});

describe('reading the settings', () => {
  it('returns numbers and the latest attempt, never a token', async () => {
    const fake = fakeWithMember();
    fake.tenant.channelAccount?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        displayNumber: '+000 0000 0000',
        verifiedName: 'Synthetic Consultancy',
        branchId: BRANCH,
        status: 'connected',
        connectedAt: NOW,
        connectedByMemberId: ME,
        disconnectedAt: null,
        tokenSealed: 'v1.synthetic.sealed.token',
      },
    ]);
    const response = await call(routesWith(), fake, actorAs('counsellor'), {
      method: 'GET',
      url: '/settings/whatsapp',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      available: true,
      numbers: [{ id: RECORD, status: 'connected', displayNumber: '+000 0000 0000' }],
      latestAttempt: null,
    });
    expect(response.body).not.toContain('synthetic.sealed');
    const query = fake.tenant.channelAccount?.findMany?.mock.calls[0]?.[0] as {
      select: Record<string, boolean>;
    };
    expect(query.select).not.toHaveProperty('tokenSealed');
  });

  it('says WhatsApp is unavailable when it is off on this server', async () => {
    const response = await call(routesWith({ mode: 'off' }), fakeWithMember(), actorAs('owner'), {
      method: 'GET',
      url: '/settings/whatsapp',
    });
    expect(response.json()).toMatchObject({ available: false, numbers: [] });
  });
});

describe('disconnecting', () => {
  it('clears the token and audits', async () => {
    const fake = fakeWithMember();
    fake.tenant.channelAccount?.findUnique?.mockResolvedValue({ id: RECORD, status: 'connected' });
    const response = await call(routesWith(), fake, actorAs('owner'), {
      method: 'POST',
      url: '/settings/whatsapp/disconnect',
      body: { channelAccountId: RECORD },
    });
    expect(response.json()).toEqual({ channelAccountId: RECORD });
    const change = fake.tenant.channelAccount?.updateMany?.mock.calls[0]?.[0] as {
      where: unknown;
      data: Record<string, unknown>;
    };
    expect(change.where).toEqual({ id: RECORD, status: 'connected' });
    expect(change.data).toMatchObject({ status: 'disconnected', tokenSealed: { unset: true } });
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.disconnect']);
  });

  it('refuses a number already disconnected', async () => {
    const fake = fakeWithMember();
    fake.tenant.channelAccount?.findUnique?.mockResolvedValue({
      id: RECORD,
      status: 'disconnected',
    });
    fake.tenant.channelAccount?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routesWith(), fake, actorAs('owner'), {
      method: 'POST',
      url: '/settings/whatsapp/disconnect',
      body: { channelAccountId: RECORD },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});
