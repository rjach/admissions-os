import type { Role } from '@aos/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../audit/audit';
import type { SessionResolver, StaffSessionActor, SupportSessionActor } from '../auth/session';
import { currentContext } from '../context';
import type { Database } from '../db/database';
import { AppError } from '../errors';
import { createLogger } from '../logger';
import type { CaptureProductEvent } from '../product-analytics';
import { buildApp } from './app';
import { healthRoute } from './health';
import { publicRoute, tenantRoute, type RegisteredRoute } from './route';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SYNTHETIC_SECRET = 'x'.repeat(32);
const WEB_ORIGIN = 'http://localhost:5173';
// Changes are accepted only from the web app's origin (see csrf.test.ts).
const FROM_WEB_APP = { origin: WEB_ORIGIN };

function actorWithRole(
  role: Role,
  organisationStatus: StaffSessionActor['organisationStatus'] = 'active',
): StaffSessionActor {
  return {
    kind: 'member',
    userId: 'cccccccccccccccccccccccc',
    orgId: ORG_A,
    role,
    branchIds: [],
    organisationStatus,
  };
}

/** A stand-in database that records audit writes and runs transactions inline. */
function fakeDatabase() {
  const auditCreate = vi.fn().mockResolvedValue({});
  const transaction = { auditEvent: { create: auditCreate } };
  const tenant = {
    ...transaction,
    $transaction: vi.fn((work: (tx: typeof transaction) => Promise<unknown>) => work(transaction)),
  };
  const db = {
    tenant,
    global: {},
    ping: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, auditCreate, runTransaction: tenant.$transaction };
}

async function appWith(
  routes: RegisteredRoute[],
  actor: StaffSessionActor | null,
  db: Database,
  captureProductEvent?: CaptureProductEvent,
) {
  const resolveSession: SessionResolver = () => Promise.resolve(actor);
  return buildApp({
    env: { WEB_ORIGIN, COOKIE_SECRET: SYNTHETIC_SECRET, NODE_ENV: 'test' },
    logger: createLogger({ level: 'silent', pretty: false }),
    db,
    resolveSession,
    routes,
    ...(captureProductEvent ? { captureProductEvent } : {}),
  });
}

const BranchSchema = z.object({ id: z.string(), name: z.string() });

const readRoute = tenantRoute({
  method: 'GET',
  url: '/organisation',
  action: 'organisation.read',
  output: z.object({ orgId: z.string() }),
  handler: () => Promise.resolve({ orgId: currentContext()?.actor?.orgId ?? 'none' }),
});

const createRoute = tenantRoute({
  method: 'POST',
  url: '/branches',
  action: 'branch.manage',
  input: { body: z.strictObject({ name: z.string().min(1) }) },
  output: BranchSchema,
  audit: { action: 'branch.create', resource: (branch) => ({ type: 'branch', id: branch.id }) },
  handler: ({ body }) =>
    Promise.resolve({ id: 'branch-1', name: body.name, internalNote: 'must not be sent' }),
});

afterEach(() => vi.restoreAllMocks());

describe('tenantRoute pipeline', () => {
  it('captures a selected workflow only after the transaction commits', async () => {
    const events: string[] = [];
    const { db, runTransaction } = fakeDatabase();
    const studentCreated = tenantRoute({
      method: 'POST',
      url: '/analytics-student',
      action: 'student.create',
      output: z.object({ studentId: z.string() }),
      audit: {
        action: 'student.create',
        resource: (result) => ({ type: 'student', id: result.studentId }),
      },
      onCommitted: () => {
        events.push('committed');
      },
      handler: () => Promise.resolve({ studentId: 'synthetic-id' }),
    });
    const app = await appWith([studentCreated], actorWithRole('owner'), db, (event) => {
      events.push(event.action);
    });
    const success = await app.inject({
      method: 'POST',
      url: '/api/analytics-student',
      headers: FROM_WEB_APP,
    });
    expect(success.statusCode).toBe(200);
    expect(events).toEqual(['committed', 'student.create']);
    runTransaction.mockRejectedValueOnce(new Error('synthetic commit failure'));
    const failure = await app.inject({
      method: 'POST',
      url: '/api/analytics-student',
      headers: FROM_WEB_APP,
    });
    expect(failure.statusCode).toBe(500);
    expect(events).toEqual(['committed', 'student.create']);
  });
  it('refuses a request with no session', async () => {
    const app = await appWith([readRoute], null, fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/organisation' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('refuses a role the permission matrix does not list', async () => {
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith([createRoute], actorWithRole('counsellor'), db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_WEB_APP,
      payload: { name: 'Main' },
    });
    expect(response.statusCode).toBe(403);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('rejects invalid input with the field path and never the value', async () => {
    const app = await appWith([createRoute], actorWithRole('owner'), fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_WEB_APP,
      payload: { name: '', unexpected: 'synthetic-value' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).toContain('body.name');
    expect(response.body).not.toContain('synthetic-value');
  });

  it('runs the handler inside the tenant context', async () => {
    const app = await appWith([readRoute], actorWithRole('finance'), fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/organisation' });
    expect(response.json()).toEqual({ orgId: ORG_A });
  });

  it('writes the audit event in the same transaction as the change', async () => {
    const { db, auditCreate, runTransaction } = fakeDatabase();
    const app = await appWith([createRoute], actorWithRole('owner'), db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_WEB_APP,
      payload: { name: 'Main' },
    });
    expect(response.statusCode).toBe(200);
    expect(runTransaction).toHaveBeenCalledOnce();
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG_A,
        action: 'branch.create',
        resourceType: 'branch',
        resourceId: 'branch-1',
      }) as unknown,
    });
  });

  it('does not open a transaction for a read', async () => {
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith([readRoute], actorWithRole('owner'), db);
    await app.inject({ method: 'GET', url: '/api/organisation' });
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('sends only the fields in the output schema', async () => {
    const app = await appWith([createRoute], actorWithRole('owner'), fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_WEB_APP,
      payload: { name: 'Main' },
    });
    expect(response.json()).toEqual({ id: 'branch-1', name: 'Main' });
  });

  it('refuses at start-up a route that changes data without an audit event', () => {
    expect(() =>
      tenantRoute({
        method: 'DELETE',
        url: '/branches/:id',
        action: 'branch.manage',
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/audit/);
  });
});

describe('a suspended organisation', () => {
  const exportRoute = tenantRoute({
    method: 'POST',
    url: '/exports',
    action: 'audit.export',
    allowedWhileSuspended: true,
    output: z.object({ id: z.string() }),
    audit: { action: 'audit.export', resource: (result) => ({ type: 'export', id: result.id }) },
    handler: () => Promise.resolve({ id: 'export-1' }),
  });

  const postBranch = (app: Awaited<ReturnType<typeof appWith>>, payload: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/api/branches', headers: FROM_WEB_APP, payload });

  it('refuses a change with organisation_suspended and runs nothing', async () => {
    const { db, runTransaction, auditCreate } = fakeDatabase();
    const app = await appWith([createRoute], actorWithRole('owner', 'suspended'), db);
    const response = await postBranch(app, { name: 'Main' });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
    expect(runTransaction).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('refuses the change before reading its input', async () => {
    const app = await appWith(
      [createRoute],
      actorWithRole('owner', 'suspended'),
      fakeDatabase().db,
    );
    const response = await postBranch(app, { name: '' });
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
  });

  it('still answers forbidden first to a role the matrix does not list', async () => {
    const app = await appWith(
      [createRoute],
      actorWithRole('counsellor', 'suspended'),
      fakeDatabase().db,
    );
    const response = await postBranch(app, { name: 'Main' });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('keeps reads open', async () => {
    const app = await appWith([readRoute], actorWithRole('owner', 'suspended'), fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/organisation' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ orgId: ORG_A });
  });

  it('runs a change marked as allowed while suspended, with its audit event', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([exportRoute], actorWithRole('owner', 'suspended'), db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/exports',
      headers: FROM_WEB_APP,
    });
    expect(response.statusCode).toBe(200);
    expect(auditCreate).toHaveBeenCalledOnce();
  });

  it('leaves an active organisation unaffected', async () => {
    const app = await appWith([createRoute], actorWithRole('owner', 'active'), fakeDatabase().db);
    const response = await postBranch(app, { name: 'Main' });
    expect(response.statusCode).toBe(200);
  });

  it('refuses at start-up a read marked as allowed while suspended: reads are always open', () => {
    expect(() =>
      tenantRoute({
        method: 'GET',
        url: '/marked-read',
        action: 'organisation.read',
        allowedWhileSuspended: true,
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/allowedWhileSuspended/);
  });
});

describe('a support session', () => {
  const SUPPORT_REQUEST = 'dddddddddddddddddddddddd';
  const STUDENT = 'eeeeeeeeeeeeeeeeeeeeeeee';

  function supportActor(
    organisationStatus: SupportSessionActor['organisationStatus'] = 'active',
  ): SupportSessionActor {
    return {
      kind: 'support',
      userId: PLATFORM_SUPPORT_ACTOR_ID,
      orgId: ORG_A,
      role: 'owner',
      branchIds: [],
      organisationStatus,
      supportAccessRequestId: SUPPORT_REQUEST,
      accessEndsAt: new Date('2099-01-01T00:00:00Z'),
    };
  }

  const handler = vi.fn(() => Promise.resolve({ id: 'result-1' }));
  const ResultSchema = z.object({ id: z.string() });
  beforeEach(() => handler.mockClear());

  const studentRead = tenantRoute({
    method: 'GET',
    url: '/students/:studentId',
    action: 'student.read',
    input: {
      params: z.strictObject({ studentId: z.string() }),
      query: z.strictObject({ view: z.optional(z.string()) }),
    },
    output: ResultSchema,
    handler,
  });

  const markedSearch = tenantRoute({
    method: 'POST',
    url: '/students/search',
    action: 'student.search',
    allowedWhileSuspended: true,
    allowedForSupport: true,
    input: { body: z.strictObject({ text: z.string() }) },
    output: ResultSchema,
    audit: { action: 'student.search', resource: () => ({ type: 'student', id: 'search' }) },
    handler,
  });

  const reveal = tenantRoute({
    method: 'POST',
    url: '/students/:studentId/reveal/passport-number',
    action: 'student.reveal_sensitive',
    allowedWhileSuspended: true,
    output: ResultSchema,
    audit: { action: 'student.reveal_passport_number', resource: (r) => ({ type: 's', id: r.id }) },
    handler,
  });

  const credentialRead = tenantRoute({
    method: 'GET',
    url: '/settings/credential',
    action: 'organisation.read',
    forbiddenForSupport: true,
    output: ResultSchema,
    handler,
  });

  const auditedActions = (auditCreate: ReturnType<typeof vi.fn>) =>
    auditCreate.mock.calls.map(
      (call: unknown[]) =>
        (call[0] as { data: { action: string; actorKind?: string; resourceId?: string } }).data,
    );

  const documentRead = tenantRoute({
    method: 'GET',
    url: '/students/:studentId/documents/:documentId',
    action: 'student.read',
    input: { params: z.strictObject({ studentId: z.string(), documentId: z.string() }) },
    output: ResultSchema,
    handler,
  });

  const supportReadIds = (auditCreate: ReturnType<typeof vi.fn>) =>
    auditedActions(auditCreate)
      .filter((event) => event.action === 'support.read')
      .map((event) => event.resourceId);

  it('runs a read and writes support.read with the route pattern and its record ID, never query values', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([studentRead], supportActor(), db);
    const response = await app.inject({
      method: 'GET',
      url: `/api/students/${STUDENT}?view=synthetic-query-value`,
    });
    expect(response.statusCode).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
    expect(auditedActions(auditCreate)).toEqual([
      {
        orgId: ORG_A,
        actorUserId: PLATFORM_SUPPORT_ACTOR_ID,
        actorKind: 'platform_support',
        action: 'support.read',
        resourceType: 'route',
        resourceId: `GET /students/:studentId studentId=${STUDENT}`,
        requestId: expect.any(String) as unknown,
      },
    ]);
    expect(JSON.stringify(auditCreate.mock.calls)).not.toContain('synthetic-query-value');
  });

  it('records every path ID in the order of the route pattern', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([documentRead], supportActor(), db);
    const response = await app.inject({
      method: 'GET',
      url: `/api/students/${STUDENT}/documents/${SUPPORT_REQUEST}`,
    });
    expect(response.statusCode).toBe(200);
    expect(supportReadIds(auditCreate)).toEqual([
      `GET /students/:studentId/documents/:documentId studentId=${STUDENT} documentId=${SUPPORT_REQUEST}`,
    ]);
  });

  it.each([
    ['free text', 'synthetic-free-text'],
    ['an upper-case ID', STUDENT.toUpperCase()],
    ['an ID with a character too many', `${STUDENT}0`],
  ])('records a path value that is not an ID (%s) as not_an_id', async (_case, value) => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([studentRead], supportActor(), db);
    await app.inject({ method: 'GET', url: `/api/students/${value}` });
    expect(supportReadIds(auditCreate)).toEqual(['GET /students/:studentId studentId=not_an_id']);
    expect(JSON.stringify(auditCreate.mock.calls)).not.toContain(value);
  });

  it('writes nothing extra for a member', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([studentRead], actorWithRole('owner'), db);
    await app.inject({ method: 'GET', url: `/api/students/${STUDENT}` });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('does not run the read when its audit event cannot be written', async () => {
    const { db, auditCreate } = fakeDatabase();
    auditCreate.mockRejectedValueOnce(new Error('synthetic write failure'));
    const app = await appWith([studentRead], supportActor(), db);
    const response = await app.inject({ method: 'GET', url: `/api/students/${STUDENT}` });
    expect(response.statusCode).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs a search marked for support, audited as support with the search event', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([markedSearch], supportActor(), db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/students/search',
      headers: FROM_WEB_APP,
      payload: { text: 'Synthetic' },
    });
    expect(response.statusCode).toBe(200);
    const events = auditedActions(auditCreate);
    expect(events.map((event) => event.action)).toEqual(['support.read', 'student.search']);
    expect(events.every((event) => event.actorKind === 'platform_support')).toBe(true);
    expect(JSON.stringify(events)).not.toContain('Synthetic');
  });

  it('refuses a change with support_read_only, runs nothing and writes only support.refused', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([createRoute], supportActor(), db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_WEB_APP,
      payload: { name: 'Synthetic refused branch' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(auditedActions(auditCreate)).toEqual([
      {
        orgId: ORG_A,
        actorUserId: PLATFORM_SUPPORT_ACTOR_ID,
        actorKind: 'platform_support',
        action: 'support.refused',
        resourceType: 'route',
        resourceId: 'POST /branches',
        requestId: expect.any(String) as unknown,
      },
    ]);
    expect(JSON.stringify(auditCreate.mock.calls)).not.toContain('Synthetic refused branch');
  });

  it('still refuses when support.refused cannot be written', async () => {
    const { db, auditCreate } = fakeDatabase();
    auditCreate.mockRejectedValueOnce(new Error('synthetic write failure'));
    const app = await appWith([reveal], supportActor(), db);
    const response = await app.inject({
      method: 'POST',
      url: `/api/students/${STUDENT}/reveal/passport-number`,
      headers: FROM_WEB_APP,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(handler).not.toHaveBeenCalled();
  });

  it('refuses a reveal, which is open while suspended but not marked for support', async () => {
    const { db, auditCreate } = fakeDatabase();
    const app = await appWith([reveal], supportActor(), db);
    const response = await app.inject({
      method: 'POST',
      url: `/api/students/${STUDENT}/reveal/passport-number`,
      headers: FROM_WEB_APP,
    });
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(handler).not.toHaveBeenCalled();
    expect(auditedActions(auditCreate).map((event) => [event.action, event.resourceId])).toEqual([
      ['support.refused', `POST /students/:studentId/reveal/passport-number studentId=${STUDENT}`],
    ]);
  });

  it('refuses a read marked as forbidden for support, and still serves it to a member', async () => {
    const { db, auditCreate } = fakeDatabase();
    const refused = await (
      await appWith([credentialRead], supportActor(), db)
    ).inject({ method: 'GET', url: '/api/settings/credential' });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(handler).not.toHaveBeenCalled();
    expect(auditedActions(auditCreate).map((event) => [event.action, event.resourceId])).toEqual([
      ['support.refused', 'GET /settings/credential'],
    ]);
    const served = await (
      await appWith([credentialRead], actorWithRole('owner'), db)
    ).inject({ method: 'GET', url: '/api/settings/credential' });
    expect(served.statusCode).toBe(200);
  });

  it('keeps reads open for support in a suspended organisation', async () => {
    const app = await appWith([studentRead], supportActor('suspended'), fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: `/api/students/${STUDENT}` });
    expect(response.statusCode).toBe(200);
  });

  it('refuses an actor of a kind it does not know, before anything runs', async () => {
    const { db, auditCreate } = fakeDatabase();
    const stranger = { ...actorWithRole('owner'), kind: 'robot' } as unknown as StaffSessionActor;
    const app = await appWith([studentRead], stranger, db);
    const response = await app.inject({ method: 'GET', url: `/api/students/${STUDENT}` });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(handler).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('refuses an actor with no kind', async () => {
    const withoutKind = { ...actorWithRole('owner'), kind: undefined };
    const app = await appWith(
      [studentRead],
      withoutKind as unknown as StaffSessionActor,
      fakeDatabase().db,
    );
    const response = await app.inject({ method: 'GET', url: `/api/students/${STUDENT}` });
    expect(response.statusCode).toBe(403);
  });

  it.each([
    ['a read marked as allowed for support', 'GET', { allowedForSupport: true }],
    ['a change marked as forbidden for support', 'POST', { forbiddenForSupport: true }],
  ] as const)('refuses at start-up %s', (_case, method, marks) => {
    expect(() =>
      tenantRoute({
        method,
        url: '/marked',
        action: 'organisation.read',
        output: z.object({}),
        audit: { action: 'organisation.read', resource: () => ({ type: 'o', id: 'o' }) },
        ...marks,
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/ForSupport/);
  });
});

describe('error handling', () => {
  it('hides the details of an unexpected error', async () => {
    const failing = tenantRoute({
      method: 'GET',
      url: '/fails',
      action: 'organisation.read',
      output: z.object({}),
      handler: () => Promise.reject(new Error('connection string leaked here')),
    });
    const app = await appWith([failing], actorWithRole('owner'), fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/fails' });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('connection string');
    expect(response.json()).toMatchObject({ error: { code: 'internal' } });
  });

  it('returns the code of an expected error', async () => {
    const missing = tenantRoute({
      method: 'GET',
      url: '/missing',
      action: 'organisation.read',
      output: z.object({}),
      handler: () => Promise.reject(new AppError('not_found', 'Branch not found')),
    });
    const app = await appWith([missing], actorWithRole('owner'), fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/missing' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: 'not_found', message: 'Branch not found' },
    });
  });

  it.each([
    ['an empty JSON body', ''],
    ['a body that is not JSON', '{"name": "Main"'],
  ])('answers %s with invalid_input, not internal', async (_case, payload) => {
    const app = await appWith([createRoute], actorWithRole('owner'), fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: { ...FROM_WEB_APP, 'content-type': 'application/json' },
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', message: 'The request is not valid' },
    });
  });

  it('answers an unknown path with not_found', async () => {
    const app = await appWith([], null, fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/nothing-here' });
    expect(response.statusCode).toBe(404);
  });
});

describe('public routes', () => {
  it('serves the health check without a session', async () => {
    const app = await appWith([healthRoute], null, fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });
});

describe('per-route rate limit', () => {
  it('refuses a public route past its own limit with rate_limited', async () => {
    const limited = publicRoute({
      method: 'POST',
      url: '/limited',
      output: z.object({}),
      rateLimit: { max: 2, timeWindow: '1 minute' },
      handler: () => Promise.resolve({}),
    });
    const app = await appWith([limited], null, fakeDatabase().db);
    const send = () => app.inject({ method: 'POST', url: '/api/limited', headers: FROM_WEB_APP });
    expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(200);
    const refused = await send();
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ error: { code: 'rate_limited' } });
  });
});

describe('the rate-limit key behind one proxy', () => {
  const PROXY = '10.0.0.1';
  const limited = publicRoute({
    method: 'POST',
    url: '/limited-by-address',
    output: z.object({}),
    rateLimit: { max: 2, timeWindow: '1 minute' },
    handler: () => Promise.resolve({}),
  });

  const sendAs = (app: Awaited<ReturnType<typeof appWith>>, forwardedFor: string) =>
    app.inject({
      method: 'POST',
      url: '/api/limited-by-address',
      remoteAddress: PROXY,
      headers: { ...FROM_WEB_APP, 'x-forwarded-for': forwardedFor },
    });

  it('ignores addresses a client writes in front of the one the proxy added', async () => {
    const app = await appWith([limited], null, fakeDatabase().db);
    expect((await sendAs(app, '198.51.100.1, 203.0.113.7')).statusCode).toBe(200);
    expect((await sendAs(app, '198.51.100.2, 203.0.113.7')).statusCode).toBe(200);
    expect((await sendAs(app, '198.51.100.3, 203.0.113.7')).statusCode).toBe(429);
  });

  it('limits each real client on its own', async () => {
    const app = await appWith([limited], null, fakeDatabase().db);
    await sendAs(app, '203.0.113.7');
    await sendAs(app, '203.0.113.7');
    expect((await sendAs(app, '203.0.113.8')).statusCode).toBe(200);
  });
});
