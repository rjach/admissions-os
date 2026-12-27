import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { StaffSessionActor } from '../auth/session';
import { currentContext, type StudentActor } from '../context';
import type { Database } from '../db/database';
import { createLogger } from '../logger';
import type { PortalSessionResolver } from '../portal-auth/portal-session';
import type { CaptureProductEvent } from '../product-analytics';
import { buildApp } from './app';
import { createPortalRoutes } from './portal-route';
import { publicRoute, tenantRoute, type RegisteredRoute } from './route';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const STUDENT_ID = 'dddddddddddddddddddddddd';
const ACCOUNT_ID = 'eeeeeeeeeeeeeeeeeeeeeeee';
const WEB_ORIGIN = 'http://localhost:5173';
const PORTAL_ORIGIN = 'http://localhost:5175';
const FROM_PORTAL = { origin: PORTAL_ORIGIN };
const FROM_WEB_APP = { origin: WEB_ORIGIN };

const STUDENT: StudentActor = {
  kind: 'student',
  portalAccountId: ACCOUNT_ID,
  studentId: STUDENT_ID,
  orgId: ORG_A,
};
const STAFF: StaffSessionActor = {
  kind: 'member',
  userId: 'cccccccccccccccccccccccc',
  orgId: ORG_A,
  role: 'owner',
  branchIds: [],
  organisationStatus: 'active',
};

function fakeDatabase(organisationStatus: 'active' | 'suspended' = 'active') {
  const auditCreate = vi.fn().mockResolvedValue({});
  const findOrganisation = vi.fn().mockResolvedValue({ status: organisationStatus });
  const transaction = { auditEvent: { create: auditCreate } };
  const tenant = {
    ...transaction,
    $transaction: vi.fn((work: (tx: typeof transaction) => Promise<unknown>) => work(transaction)),
  };
  const db = {
    tenant,
    global: {},
    directory: { organisation: { findUnique: findOrganisation } },
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, auditCreate, findOrganisation, runTransaction: tenant.$transaction };
}

/** The real app with a fixed staff actor and a fixed portal student (or nobody for either). */
async function appWith(
  routes: (portal: ReturnType<typeof createPortalRoutes>) => RegisteredRoute[],
  who: { staff?: StaffSessionActor | null; student?: StudentActor | null },
  db: Database = fakeDatabase().db,
  captureProductEvent?: CaptureProductEvent,
) {
  const resolvePortalSession: PortalSessionResolver = () => Promise.resolve(who.student ?? null);
  const portal = createPortalRoutes({ resolvePortalSession, secureCookies: false });
  return buildApp({
    env: {
      WEB_ORIGIN,
      PORTAL_ORIGIN,
      COOKIE_SECRET: 'x'.repeat(32),
      NODE_ENV: 'test',
    },
    logger: createLogger({ level: 'silent', pretty: false }),
    db,
    resolveSession: () => Promise.resolve(who.staff ?? null),
    routes: routes(portal),
    ...(captureProductEvent ? { captureProductEvent } : {}),
  });
}

const ConsentBody = z.strictObject({ aiReadingAccepted: z.boolean() });

const portalOnly = (portal: ReturnType<typeof createPortalRoutes>) => [
  portal.portalRoute({
    method: 'GET',
    url: '/portal/whoami',
    output: z.object({ studentId: z.string(), orgId: z.string() }),
    handler: ({ student }) =>
      Promise.resolve({
        studentId: student.studentId,
        orgId: currentContext()?.student?.orgId ?? 'none',
        portalAccountId: 'must not be sent',
      }),
  }),
  portal.portalRoute({
    method: 'POST',
    url: '/portal/consent-test',
    input: { body: ConsentBody },
    output: z.object({ studentId: z.string() }),
    audit: { action: 'consent.give', resource: (out) => ({ type: 'student', id: out.studentId }) },
    handler: ({ student }) => Promise.resolve({ studentId: student.studentId }),
  }),
  portal.portalRoute({
    method: 'POST',
    url: '/portal/privacy-test',
    allowedWhileSuspended: true,
    output: z.object({ studentId: z.string() }),
    audit: {
      action: 'data_request.create',
      resource: (out) => ({ type: 'student', id: out.studentId }),
    },
    handler: ({ student }) => Promise.resolve({ studentId: student.studentId }),
  }),
  portal.portalPublicRoute({
    method: 'POST',
    url: '/portal/auth/test-step',
    output: z.object({ ok: z.boolean() }),
    rateLimit: { max: 2, timeWindow: '1 minute' },
    handler: () => Promise.resolve({ ok: true }),
  }),
];

const staffRoute = tenantRoute({
  method: 'POST',
  url: '/branches',
  action: 'branch.manage',
  output: z.object({ ok: z.boolean() }),
  audit: { action: 'branch.create', resource: () => ({ type: 'branch', id: 'b' }) },
  handler: () => Promise.resolve({ ok: true }),
});

afterEach(() => vi.restoreAllMocks());

describe('portalRoute pipeline', () => {
  it('refuses a request with no portal session', async () => {
    const app = await appWith(portalOnly, { student: null });
    const response = await app.inject({ method: 'GET', url: '/api/portal/whoami' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('refuses a staff session: portal routes read only the portal session', async () => {
    const app = await appWith(portalOnly, { staff: STAFF, student: null });
    const response = await app.inject({ method: 'GET', url: '/api/portal/whoami' });
    expect(response.statusCode).toBe(401);
  });

  it('runs as the student from the session, in their organisation, and sends only output fields', async () => {
    const app = await appWith(portalOnly, { student: STUDENT });
    const response = await app.inject({ method: 'GET', url: '/api/portal/whoami' });
    expect(response.json()).toEqual({ studentId: STUDENT_ID, orgId: ORG_A });
  });

  it('rejects invalid input with the path and never the value', async () => {
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith(portalOnly, { student: STUDENT }, db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/portal/consent-test',
      headers: FROM_PORTAL,
      payload: { aiReadingAccepted: 'SYNTHETIC-VALUE', orgId: 'SYNTHETIC-ORG' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC-VALUE');
    expect(response.body).not.toContain('SYNTHETIC-ORG');
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('writes the audit event as the student, in the change transaction', async () => {
    const { db, auditCreate, runTransaction } = fakeDatabase();
    const app = await appWith(portalOnly, { student: STUDENT }, db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/portal/consent-test',
      headers: FROM_PORTAL,
      payload: { aiReadingAccepted: true },
    });
    expect(response.statusCode).toBe(200);
    expect(runTransaction).toHaveBeenCalledOnce();
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG_A,
        actorUserId: ACCOUNT_ID,
        actorKind: 'student',
        action: 'consent.give',
        resourceType: 'student',
        resourceId: STUDENT_ID,
      }) as unknown,
    });
  });

  it('counts a student change only once it has committed', async () => {
    const captured: string[] = [];
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith(portalOnly, { student: STUDENT }, db, (event) =>
      captured.push(event.action),
    );
    const give = () =>
      app.inject({
        method: 'POST',
        url: '/api/portal/consent-test',
        headers: FROM_PORTAL,
        payload: { aiReadingAccepted: true },
      });
    expect((await give()).statusCode).toBe(200);
    runTransaction.mockRejectedValueOnce(new Error('synthetic commit failure'));
    expect((await give()).statusCode).toBe(500);
    expect(captured).toEqual(['consent.give']);
  });

  it('refuses at start-up a portal change without an audit event', () => {
    const portal = createPortalRoutes({
      resolvePortalSession: () => Promise.resolve(null),
      secureCookies: false,
    });
    expect(() =>
      portal.portalRoute({
        method: 'POST',
        url: '/portal/change',
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/audit/);
  });

  it.each(['/students', '/portalish/me', '/admin/portal'])(
    'refuses at start-up a portal route at %s',
    (url) => {
      const portal = createPortalRoutes({
        resolvePortalSession: () => Promise.resolve(null),
        secureCookies: false,
      });
      expect(() =>
        portal.portalRoute({
          method: 'GET',
          url,
          output: z.object({}),
          handler: () => Promise.resolve({}),
        }),
      ).toThrow(/\/portal\//);
      expect(() =>
        portal.portalPublicRoute({
          method: 'GET',
          url,
          output: z.object({}),
          handler: () => Promise.resolve({}),
        }),
      ).toThrow(/\/portal\//);
    },
  );

  it('applies a public portal step’s own rate limit', async () => {
    const app = await appWith(portalOnly, {});
    const send = () =>
      app.inject({ method: 'POST', url: '/api/portal/auth/test-step', headers: FROM_PORTAL });
    expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(200);
    expect((await send()).json()).toMatchObject({ error: { code: 'rate_limited' } });
  });
});

describe('a portal student whose organisation is suspended', () => {
  const send = (app: Awaited<ReturnType<typeof appWith>>, url: string, payload?: unknown) =>
    app.inject({ method: 'POST', url, headers: FROM_PORTAL, ...(payload ? { payload } : {}) });

  it('refuses a change with organisation_suspended and runs nothing', async () => {
    const { db, runTransaction, findOrganisation } = fakeDatabase('suspended');
    const app = await appWith(portalOnly, { student: STUDENT }, db);
    const response = await send(app, '/api/portal/consent-test', { aiReadingAccepted: true });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
    expect(runTransaction).not.toHaveBeenCalled();
    expect(findOrganisation).toHaveBeenCalledWith({
      where: { id: ORG_A },
      select: { status: true },
    });
  });

  it('refuses the change before reading its input', async () => {
    const app = await appWith(portalOnly, { student: STUDENT }, fakeDatabase('suspended').db);
    const response = await send(app, '/api/portal/consent-test', { aiReadingAccepted: 'no' });
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
  });

  it('keeps reads open without looking up the organisation', async () => {
    const { db, findOrganisation } = fakeDatabase('suspended');
    const app = await appWith(portalOnly, { student: STUDENT }, db);
    const response = await app.inject({ method: 'GET', url: '/api/portal/whoami' });
    expect(response.statusCode).toBe(200);
    expect(findOrganisation).not.toHaveBeenCalled();
  });

  it('runs a change marked as allowed while suspended, with its audit event', async () => {
    const { db, auditCreate } = fakeDatabase('suspended');
    const app = await appWith(portalOnly, { student: STUDENT }, db);
    const response = await send(app, '/api/portal/privacy-test');
    expect(response.statusCode).toBe(200);
    expect(auditCreate).toHaveBeenCalledOnce();
  });

  it('leaves a student of an active organisation unaffected', async () => {
    const app = await appWith(portalOnly, { student: STUDENT }, fakeDatabase('active').db);
    const response = await send(app, '/api/portal/consent-test', { aiReadingAccepted: true });
    expect(response.statusCode).toBe(200);
  });

  it('refuses a change when the organisation cannot be found', async () => {
    const { db, findOrganisation } = fakeDatabase();
    findOrganisation.mockResolvedValue(null);
    const app = await appWith(portalOnly, { student: STUDENT }, db);
    const response = await send(app, '/api/portal/consent-test', { aiReadingAccepted: true });
    expect(response.statusCode).toBe(401);
  });
});

describe('separation of the staff and portal pipelines', () => {
  it('refuses a student on a staff route: the staff resolver never returns a student', async () => {
    const app = await appWith(() => [staffRoute], { staff: null, student: STUDENT });
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_WEB_APP,
    });
    expect(response.statusCode).toBe(401);
  });

  it.each([
    [
      'tenantRoute',
      tenantRoute({
        method: 'GET',
        url: '/portal/me',
        action: 'organisation.read',
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ],
    [
      'publicRoute',
      publicRoute({
        method: 'POST',
        url: '/portal/auth/sign-in/start',
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ],
  ])('refuses at start-up a %s under /portal/', async (_kind, route) => {
    await expect(appWith(() => [route], {})).rejects.toThrow(/only portalRoute/);
  });
});

describe('cross-site refusal for portal routes', () => {
  it('accepts a portal change from the portal origin', async () => {
    const app = await appWith(portalOnly, { student: STUDENT });
    const response = await app.inject({
      method: 'POST',
      url: '/api/portal/consent-test',
      headers: FROM_PORTAL,
      payload: { aiReadingAccepted: true },
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses a portal change from the staff web app', async () => {
    const app = await appWith(portalOnly, { student: STUDENT });
    const response = await app.inject({
      method: 'POST',
      url: '/api/portal/consent-test',
      headers: FROM_WEB_APP,
      payload: { aiReadingAccepted: true },
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses a staff change from the portal origin', async () => {
    const app = await appWith(() => [staffRoute], { staff: STAFF });
    const response = await app.inject({
      method: 'POST',
      url: '/api/branches',
      headers: FROM_PORTAL,
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses every portal change when no portal origin is configured', async () => {
    const portal = createPortalRoutes({
      resolvePortalSession: () => Promise.resolve(STUDENT),
      secureCookies: false,
    });
    const app = await buildApp({
      env: { WEB_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
      logger: createLogger({ level: 'silent', pretty: false }),
      db: fakeDatabase().db,
      resolveSession: () => Promise.resolve(null),
      routes: portalOnly(portal),
    });
    const response = await app.inject({
      method: 'POST',
      url: '/api/portal/consent-test',
      headers: FROM_WEB_APP,
      payload: { aiReadingAccepted: true },
    });
    expect(response.statusCode).toBe(403);
  });
});
