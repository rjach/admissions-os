import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  adminEmailFor,
  adminPost,
  buildAdminApp,
  signedInAdmin,
  type AdminSignedIn,
} from '../../test/admin-harness';
import { get, TestClock } from '../../test/auth-harness';

/**
 * A staff invite, role change or deactivation and its admin audit event are
 * one transaction (docs/12-platform-admin.md, security control 4). When the
 * audit write fails, the change must not be saved either.
 */

const AUDIT_FAILURE = 'Synthetic audit write failure';

type Client = Record<string | symbol, unknown>;
type AnyFunction = (...args: unknown[]) => unknown;

const isFunction = (value: unknown): value is AnyFunction => typeof value === 'function';

function boundOrValue(value: unknown, target: Client): unknown {
  return isFunction(value) ? value.bind(target) : value;
}

/**
 * Wraps a client so that creating an admin audit event for one of `actions`
 * fails, on the client itself and inside any transaction it opens. It does
 * not care which admin client writes the event.
 */
function failingAuditOn<TClient>(client: TClient, actions: ReadonlySet<string>): TClient {
  return new Proxy(client as Client, {
    get(target, property): unknown {
      const value: unknown = Reflect.get(target, property, target);
      if (property === 'platformAuditEvent') return failingCreate(value as Client, actions);
      if (property !== '$transaction' || !isFunction(value)) return boundOrValue(value, target);
      return (work: unknown, ...rest: unknown[]): unknown => {
        if (!isFunction(work)) return value.apply(target, [work, ...rest]);
        const wrapped = (transaction: unknown) => work(failingAuditOn(transaction, actions));
        return value.apply(target, [wrapped, ...rest]);
      };
    },
  }) as TClient;
}

function failingCreate(delegate: Client, actions: ReadonlySet<string>): Client {
  return new Proxy(delegate, {
    get(target, property): unknown {
      const value: unknown = Reflect.get(target, property, target);
      if (property !== 'create' || !isFunction(value)) return boundOrValue(value, target);
      return (args: { data: { action: string } }): unknown =>
        actions.has(args.data.action)
          ? Promise.reject(new Error(AUDIT_FAILURE))
          : value.apply(target, [args]);
    },
  });
}

function withFailingStaffAudit(db: Database): Database {
  const actions = new Set(['staff.invite', 'staff.roles_change', 'staff.deactivate']);
  return {
    ...db,
    admin: failingAuditOn(db.admin, actions),
    adminAuth: failingAuditOn(db.adminAuth, actions),
  };
}

let db: Database;
let app: FastifyInstance;
let failingApp: FastifyInstance;
let clock: TestClock;
let owner: AdminSignedIn & { staffId: string };

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  clock = new TestClock();
  app = await buildAdminApp(db, clock);
  failingApp = await buildAdminApp(withFailingStaffAudit(db), clock);
  owner = await signedInAdmin(app, db, clock, ['platform_owner']);
});

afterAll(async () => {
  await app.close();
  await failingApp.close();
  await db.disconnect();
});

const staffRecord = (staffId: string) =>
  db.admin.platformStaff.findUnique({
    where: { id: staffId },
    select: { roles: true, status: true },
  });

const auditEventsFor = (staffId: string) =>
  db.admin.platformAuditEvent.findMany({
    where: { targetType: 'platform_staff', targetId: staffId },
    select: { action: true, staffId: true, reason: true },
  });

describe('a staff change whose audit event cannot be written', () => {
  it('keeps the old roles and the sessions', async () => {
    const staff = await signedInAdmin(app, db, clock, ['support']);
    const response = await adminPost(
      failingApp,
      `/admin/staff/${staff.staffId}/roles`,
      { roles: ['platform_owner'], reason: 'Synthetic promotion' },
      owner.cookie,
    );
    expect(response.statusCode).toBe(500);
    expect(await staffRecord(staff.staffId)).toEqual({ roles: ['support'], status: 'active' });
    expect((await get(app, '/admin/auth/session', staff.cookie)).statusCode).toBe(200);
  });

  it('keeps the person active', async () => {
    const staff = await signedInAdmin(app, db, clock, ['support']);
    const response = await adminPost(
      failingApp,
      `/admin/staff/${staff.staffId}/deactivate`,
      { reason: 'Synthetic leaver' },
      owner.cookie,
    );
    expect(response.statusCode).toBe(500);
    expect(await staffRecord(staff.staffId)).toEqual({ roles: ['support'], status: 'active' });
    expect((await get(app, '/admin/auth/session', staff.cookie)).statusCode).toBe(200);
  });

  it('creates no invited person', async () => {
    const email = adminEmailFor('unaudited-invite');
    const response = await adminPost(
      failingApp,
      '/admin/staff/invite',
      { email, name: 'Synthetic Invitee', roles: ['support'], reason: 'Synthetic hire' },
      owner.cookie,
    );
    expect(response.statusCode).toBe(500);
    const created = await db.adminAuth.platformStaff.findUnique({
      where: { email },
      select: { id: true },
    });
    expect(created).toBeNull();
  });
});

describe('a staff change that succeeds', () => {
  it('writes one audit event with the reason, by the person who made it', async () => {
    const staff = await signedInAdmin(app, db, clock, ['support']);
    const changed = await adminPost(
      app,
      `/admin/staff/${staff.staffId}/roles`,
      { roles: ['finance'], reason: 'Moved to finance' },
      owner.cookie,
    );
    expect(changed.statusCode).toBe(200);
    const deactivated = await adminPost(
      app,
      `/admin/staff/${staff.staffId}/deactivate`,
      { reason: 'Left the company' },
      owner.cookie,
    );
    expect(deactivated.statusCode).toBe(200);
    expect(await auditEventsFor(staff.staffId)).toEqual(
      expect.arrayContaining([
        { action: 'staff.roles_change', staffId: owner.staffId, reason: 'Moved to finance' },
        { action: 'staff.deactivate', staffId: owner.staffId, reason: 'Left the company' },
      ]),
    );
    const changes = (await auditEventsFor(staff.staffId)).filter((event) =>
      event.action.startsWith('staff.'),
    );
    expect(changes).toHaveLength(2);
  });
});
