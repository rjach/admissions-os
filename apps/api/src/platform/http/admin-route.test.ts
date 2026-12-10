import type { PlatformRole } from '@aos/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AdminActor } from '../admin-auth/admin-session';
import type { Actor } from '../context';
import type { Database } from '../db/database';
import { createLogger } from '../logger';
import { sessionOf } from '../../test/session-actor';
import { adminPublicRoute, adminRoute } from './admin-route';
import { buildApp } from './app';
import { publicRoute, tenantRoute, type RegisteredRoute } from './route';

const WEB_ORIGIN = 'http://localhost:5173';
const ADMIN_ORIGIN = 'http://localhost:5174';
const FROM_ADMIN = { origin: ADMIN_ORIGIN };
const STAFF_ID = 'dddddddddddddddddddddddd';
const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';

function adminWith(...roles: PlatformRole[]): AdminActor {
  return { staffId: STAFF_ID, roles };
}

const customerOwner: Actor = {
  userId: 'cccccccccccccccccccccccc',
  orgId: ORG_A,
  role: 'owner',
  branchIds: [],
};

/** Records admin audit writes and tenant audit copies; runs transactions inline. */
function fakeDatabase() {
  const platformAuditCreate = vi.fn().mockResolvedValue({ id: 'e1' });
  const tenantAuditCreate = vi.fn().mockResolvedValue({ id: 't1' });
  const transaction = { platformAuditEvent: { create: platformAuditCreate } };
  const admin = {
    ...transaction,
    $transaction: vi.fn((work: (tx: typeof transaction) => Promise<unknown>) => work(transaction)),
  };
  const db = {
    admin,
    adminAuth: {},
    tenant: {
      $transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) =>
        work({ auditEvent: { create: tenantAuditCreate } }),
      ),
    },
    global: {},
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, platformAuditCreate, tenantAuditCreate, runTransaction: admin.$transaction };
}

interface AppOptions {
  admin?: AdminActor | null;
  customer?: Actor | null;
  adminOrigin?: string;
}

function appWith(routes: RegisteredRoute[], db: Database, options: AppOptions = {}) {
  return buildApp({
    env: {
      WEB_ORIGIN,
      COOKIE_SECRET: 'x'.repeat(32),
      NODE_ENV: 'test',
      ...(options.adminOrigin === undefined ? { ADMIN_ORIGIN } : {}),
    },
    logger: createLogger({ level: 'silent', pretty: false }),
    db,
    resolveSession: () => Promise.resolve(sessionOf(options.customer ?? null)),
    resolveAdminSession: () => Promise.resolve(options.admin ?? null),
    routes,
  });
}

const PlanBody = z.strictObject({ planCode: z.string().min(1), reason: z.string().min(5) });

const changePlanRoute = adminRoute({
  method: 'POST',
  url: '/admin/tenants/:organisationId/plan',
  action: 'plan.change',
  input: { body: PlanBody, params: z.strictObject({ organisationId: z.string() }) },
  output: z.object({ organisationId: z.string(), planChangeId: z.string() }),
  audit: {
    action: 'plan.change',
    target: (result) => ({ type: 'organisation', id: result.organisationId }),
    tenantCopy: (result) => ({
      orgId: result.organisationId,
      resourceType: 'plan_change',
      resourceId: result.planChangeId,
    }),
  },
  handler: ({ params }) =>
    Promise.resolve({
      organisationId: params.organisationId,
      planChangeId: 'pc-1',
      internalNote: 'must not be sent',
    }),
});

const readTenantsRoute = adminRoute({
  method: 'GET',
  url: '/admin/tenants',
  action: 'tenant.read',
  output: z.object({ count: z.number() }),
  handler: () => Promise.resolve({ count: 0 }),
});

const changePlan = (
  app: Awaited<ReturnType<typeof appWith>>,
  payload: object,
  headers = FROM_ADMIN,
) =>
  app.inject({
    method: 'POST',
    url: `/api/admin/tenants/${ORG_A}/plan`,
    headers,
    payload,
  });

const validChange = { planCode: 'np-growth-monthly', reason: 'Owner asked to upgrade' };

describe('adminRoute pipeline', () => {
  it('refuses a request with no admin session', async () => {
    const app = await appWith([readTenantsRoute], fakeDatabase().db);
    const response = await app.inject({ method: 'GET', url: '/api/admin/tenants' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('refuses a customer session, even an owner, on an admin route', async () => {
    const app = await appWith([readTenantsRoute], fakeDatabase().db, { customer: customerOwner });
    const response = await app.inject({ method: 'GET', url: '/api/admin/tenants' });
    expect(response.statusCode).toBe(401);
  });

  it('refuses an admin session on a customer route', async () => {
    const customerRoute = tenantRoute({
      method: 'GET',
      url: '/organisation',
      action: 'organisation.read',
      output: z.object({}),
      handler: () => Promise.resolve({}),
    });
    const app = await appWith([customerRoute], fakeDatabase().db, {
      admin: adminWith('platform_owner'),
    });
    const response = await app.inject({ method: 'GET', url: '/api/organisation' });
    expect(response.statusCode).toBe(401);
  });

  it('refuses a platform role the admin matrix does not list', async () => {
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith([changePlanRoute], db, { admin: adminWith('support') });
    const response = await changePlan(app, validChange);
    expect(response.statusCode).toBe(403);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('refuses a change without a reason, naming the field and not the values', async () => {
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith([changePlanRoute], db, { admin: adminWith('finance') });
    const response = await changePlan(app, { planCode: 'np-growth-monthly' });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('body.reason');
    expect(response.body).not.toContain('np-growth-monthly');
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('refuses a change whose route schema forgot the reason', async () => {
    const forgetful = adminRoute({
      method: 'POST',
      url: '/admin/forgetful',
      action: 'flag.manage',
      input: { body: z.strictObject({ key: z.string() }) },
      output: z.object({ id: z.string() }),
      audit: { action: 'flag.set', target: () => ({ type: 'flag', id: 'f' }) },
      handler: () => Promise.resolve({ id: 'f' }),
    });
    const { db, runTransaction } = fakeDatabase();
    const app = await appWith([forgetful], db, { admin: adminWith('platform_owner') });
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/forgetful',
      headers: FROM_ADMIN,
      payload: { key: 'ai.x' },
    });
    expect(response.statusCode).toBe(400);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('writes the admin audit event, with the reason, in the transaction of the change', async () => {
    const { db, platformAuditCreate, runTransaction } = fakeDatabase();
    const app = await appWith([changePlanRoute], db, { admin: adminWith('finance') });
    const response = await changePlan(app, validChange);
    expect(response.statusCode).toBe(200);
    expect(runTransaction).toHaveBeenCalledOnce();
    expect(platformAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        staffId: STAFF_ID,
        action: 'plan.change',
        targetType: 'organisation',
        targetId: ORG_A,
        reason: 'Owner asked to upgrade',
      }) as unknown,
      select: { id: true },
    });
  });

  it('copies the change to the tenant audit log as Admissions OS support', async () => {
    const { db, tenantAuditCreate } = fakeDatabase();
    const app = await appWith([changePlanRoute], db, { admin: adminWith('finance') });
    await changePlan(app, validChange);
    expect(tenantAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG_A,
        actorKind: 'platform_support',
        action: 'plan.change',
        resourceType: 'plan_change',
        resourceId: 'pc-1',
      }) as unknown,
      select: { id: true },
    });
    const copied = JSON.stringify(tenantAuditCreate.mock.calls);
    expect(copied).not.toContain(STAFF_ID);
    expect(copied).not.toContain('Owner asked to upgrade');
  });

  it('fails the change when the admin audit write fails', async () => {
    const { db, platformAuditCreate } = fakeDatabase();
    platformAuditCreate.mockRejectedValueOnce(new Error('write failed'));
    const app = await appWith([changePlanRoute], db, { admin: adminWith('finance') });
    const response = await changePlan(app, validChange);
    expect(response.statusCode).toBe(500);
  });

  it('sends only the fields in the output schema', async () => {
    const app = await appWith([changePlanRoute], fakeDatabase().db, {
      admin: adminWith('platform_owner'),
    });
    const response = await changePlan(app, validChange);
    expect(response.json()).toEqual({ organisationId: ORG_A, planChangeId: 'pc-1' });
  });

  it('does not open a transaction or write an audit event for a read', async () => {
    const { db, runTransaction, platformAuditCreate } = fakeDatabase();
    const app = await appWith([readTenantsRoute], db, { admin: adminWith('support') });
    const response = await app.inject({ method: 'GET', url: '/api/admin/tenants' });
    expect(response.statusCode).toBe(200);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(platformAuditCreate).not.toHaveBeenCalled();
  });
});

describe('a change whose service records its own audit event', () => {
  const staffRoute = (handler: (reason: string) => Promise<{ staffId: string }>) =>
    adminRoute({
      method: 'POST',
      url: '/admin/staff/:staffId/deactivate',
      action: 'staff.manage',
      input: {
        params: z.strictObject({ staffId: z.string() }),
        body: z.strictObject({ reason: z.string().min(1) }),
      },
      output: z.object({ staffId: z.string() }),
      audit: {
        action: 'staff.deactivate',
        target: (result) => ({ type: 'platform_staff', id: result.staffId }),
        recordedWithChange: true,
      },
      handler: ({ body }) => handler(body.reason),
    });

  it('hands the reason to the service and writes no event of its own', async () => {
    const { db, platformAuditCreate, runTransaction } = fakeDatabase();
    const service = vi.fn((_reason: string) => Promise.resolve({ staffId: 's1' }));
    const app = await appWith([staffRoute(service)], db, { admin: adminWith('platform_owner') });
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/staff/s1/deactivate',
      headers: FROM_ADMIN,
      payload: { reason: 'Left the company' },
    });
    expect(response.statusCode).toBe(200);
    expect(service).toHaveBeenCalledWith('Left the company');
    expect(platformAuditCreate).not.toHaveBeenCalled();
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('refuses one that also asks for a tenant copy', () => {
    expect(() =>
      adminRoute({
        method: 'POST',
        url: '/admin/staff/:staffId/roles',
        action: 'staff.manage',
        input: { body: z.strictObject({ reason: z.string() }) },
        output: z.object({ staffId: z.string() }),
        audit: {
          action: 'staff.roles_change',
          target: () => ({ type: 'platform_staff', id: 's1' }),
          tenantCopy: () => ({ orgId: ORG_A, resourceType: 'x', resourceId: 'y' }),
          recordedWithChange: true,
        },
        handler: () => Promise.resolve({ staffId: 's1' }),
      }),
    ).toThrow('cannot copy to a tenant an event its service records');
  });
});

describe('admin route declarations', () => {
  it('refuses an admin route that changes data without an audit event', () => {
    expect(() =>
      adminRoute({
        method: 'POST',
        url: '/admin/x',
        action: 'flag.manage',
        input: { body: PlanBody },
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/audit/);
  });

  it('refuses an admin route outside /admin/', () => {
    expect(() =>
      adminRoute({
        method: 'GET',
        url: '/tenants',
        action: 'tenant.read',
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/\/admin/);
  });

  it.each([
    [
      'tenantRoute',
      () =>
        tenantRoute({
          method: 'GET',
          url: '/admin/tenants',
          action: 'organisation.read',
          output: z.object({}),
          handler: () => Promise.resolve({}),
        }),
    ],
    [
      'publicRoute',
      () =>
        publicRoute({
          method: 'GET',
          url: '/admin/health',
          output: z.object({}),
          handler: () => Promise.resolve({}),
        }),
    ],
  ])('refuses a %s under /admin/', (_kind, declare) => {
    expect(declare).toThrow(/only adminRoute/);
  });
});

describe('cross-site refusal between the two apps', () => {
  const adminSignIn = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/ping',
    output: z.object({ ok: z.boolean() }),
    handler: () => Promise.resolve({ ok: true }),
  });
  const customerChange = publicRoute({
    method: 'POST',
    url: '/auth/ping',
    output: z.object({ ok: z.boolean() }),
    handler: () => Promise.resolve({ ok: true }),
  });

  it('accepts an admin change from the admin portal origin', async () => {
    const app = await appWith([adminSignIn], fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/auth/ping',
      headers: FROM_ADMIN,
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses an admin change from the customer web app origin', async () => {
    const app = await appWith([adminSignIn], fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/auth/ping',
      headers: { origin: WEB_ORIGIN },
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses an admin change sent to an encoded path from the web app origin', async () => {
    const app = await appWith([adminSignIn], fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/%61dmin/auth/ping',
      headers: { origin: WEB_ORIGIN },
    });
    expect(response.statusCode).not.toBe(200);
  });

  it('refuses an admin change with Origin: null, even with a referer from the admin portal', async () => {
    const app = await appWith([adminSignIn], fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/auth/ping',
      headers: { origin: 'null', referer: `${ADMIN_ORIGIN}/tenants` },
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses a customer change from the admin portal origin', async () => {
    const app = await appWith([customerChange], fakeDatabase().db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/ping',
      headers: FROM_ADMIN,
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses every admin change when no admin origin is configured', async () => {
    const app = await appWith([adminSignIn], fakeDatabase().db, { adminOrigin: 'unset' });
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/auth/ping',
      headers: FROM_ADMIN,
    });
    expect(response.statusCode).toBe(403);
  });
});
