import { CreateTenantBodySchema, KNOWN_FEATURE_FLAGS, AI_DOCUMENT_READING_FLAG } from '@aos/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { ADMIN_IDLE_TIMEOUT_MS } from '../../platform/admin-auth/admin-session';
import { MAX_FAILED_ATTEMPTS } from '../../platform/auth/attempt-claim';
import { totpAt } from '../../platform/auth/totp';
import { createDatabase, type Database } from '../../platform/db/database';
import { TenantScopeError } from '../../platform/db/tenant-scope';
import { isFeatureEnabled } from '../../platform/flags/feature-flags';
import {
  adminCookieFrom,
  adminPost,
  buildAdminApp,
  createActiveStaff,
  enrolFromPending,
  FROM_ADMIN,
  signedInAdmin,
  tenantBody,
  type AdminSignedIn,
} from '../../test/admin-harness';
import {
  acceptAndEnrol,
  base32Decode,
  get,
  post,
  SYNTHETIC_PASSWORD,
  TestClock,
  tokenFromInviteUrl,
} from '../../test/auth-harness';
import { createTenant as createTenantRecords } from './admin-tenants.service';

/**
 * The admin portal on a real MongoDB: admin sign-in, create tenant and the
 * handoff to the customer's owner, plan changes and their three records,
 * flags, the admin audit log, and the wall between the two kinds of session.
 */

let db: Database;
let app: FastifyInstance;
let clock: TestClock;
let owner: AdminSignedIn & { staffId: string; email: string };
const notifySignIn = vi.fn(
  (
    _transaction: unknown,
    _staffId: string,
    _at: Date,
    _requestId: string,
    _context: { clientAddress: string; userAgent: string },
  ) => Promise.resolve(),
);

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  clock = new TestClock();
  app = await buildAdminApp(db, clock, { onSuccessfulSignIn: notifySignIn });
  owner = await signedInAdmin(app, db, clock, ['platform_owner']);
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

const adminGet = (url: string, cookie: string) => get(app, url, cookie);

async function createTenant(label: string, overrides: Record<string, unknown> = {}) {
  const body = tenantBody(label, overrides);
  const created = await adminPost(app, '/admin/tenants', body, owner.cookie);
  expect(created.statusCode, created.body).toBe(200);
  return { ...created.json<{ organisationId: string; inviteUrl: string }>(), body };
}

describe('admin sign-in', () => {
  it('notifies only after completed two-factor sign-in', async () => {
    const staff = await createActiveStaff(db, ['support'], 'alert-check');
    const before = notifySignIn.mock.calls.length;
    const pending = await adminPost(app, '/admin/auth/sign-in', {
      email: staff.email,
      password: SYNTHETIC_PASSWORD,
    });
    expect(pending.statusCode).toBe(200);
    expect(notifySignIn.mock.calls).toHaveLength(before);
    await enrolFromPending(app, clock, adminCookieFrom(pending));
    expect(notifySignIn.mock.calls).toHaveLength(before + 1);
    expect(notifySignIn).toHaveBeenLastCalledWith(
      expect.anything(),
      staff.id,
      clock.now(),
      expect.any(String),
      expect.anything(),
    );
  });
  it('takes a new admin from password to an enrolled, working session', async () => {
    const session = await adminGet('/admin/auth/session', owner.cookie);
    expect(session.statusCode).toBe(200);
    expect(session.json()).toMatchObject({
      staff: { id: owner.staffId, email: owner.email, roles: ['platform_owner'] },
    });
  });

  it('asks for the code on the next sign-in and refuses the pending session before it', async () => {
    const staff = await signedInAdmin(app, db, clock, ['support']);
    clock.nextTotpStep();
    const again = await adminPost(app, '/admin/auth/sign-in', {
      email: staff.email,
      password: SYNTHETIC_PASSWORD,
    });
    expect(again.json()).toEqual({ next: 'two_factor' });
    const pending = adminCookieFrom(again);
    expect((await adminGet('/admin/auth/session', pending)).statusCode).toBe(401);
    const verified = await adminPost(
      app,
      '/admin/auth/two-factor',
      { code: totpAt(staff.totpSecret, clock.now()) },
      pending,
    );
    expect(verified.statusCode).toBe(200);
    expect((await adminGet('/admin/auth/session', adminCookieFrom(verified))).statusCode).toBe(200);
  });

  it('signs an admin out after 30 idle minutes', async () => {
    const localClock = new TestClock();
    const localApp = await buildAdminApp(db, localClock);
    const staff = await signedInAdmin(localApp, db, localClock, ['support']);
    localClock.advance(ADMIN_IDLE_TIMEOUT_MS + 1000);
    expect((await get(localApp, '/admin/auth/session', staff.cookie)).statusCode).toBe(401);
    await localApp.close();
  });

  it('counts parallel wrong passwords against the limit and locks the account', async () => {
    const staff = await createActiveStaff(db, ['support'], 'lockout');
    const attempts = Array.from({ length: MAX_FAILED_ATTEMPTS * 2 }, () =>
      adminPost(app, '/admin/auth/sign-in', { email: staff.email, password: 'wrong-password-000' }),
    );
    const responses = await Promise.all(attempts);
    expect(responses.every((response) => response.statusCode === 401)).toBe(true);
    const right = await adminPost(app, '/admin/auth/sign-in', {
      email: staff.email,
      password: SYNTHETIC_PASSWORD,
    });
    expect(right.statusCode).toBe(401);

    const events = await db.admin.platformAuditEvent.findMany({
      where: { targetId: staff.id },
      select: { action: true },
    });
    const actions = events.map((event) => event.action);
    expect(actions.filter((action) => action === 'admin.sign_in_failed')).toHaveLength(
      MAX_FAILED_ATTEMPTS,
    );
    expect(actions).toContain('admin.locked');
    expect(actions).toContain('admin.sign_in_refused_locked');
  });
});

describe('admin two-factor setup', () => {
  async function pendingSession(email: string): Promise<string> {
    const signedIn = await adminPost(app, '/admin/auth/sign-in', {
      email,
      password: SYNTHETIC_PASSWORD,
    });
    expect(signedIn.json()).toEqual({ next: 'enrol_two_factor' });
    return adminCookieFrom(signedIn);
  }

  it('creates the secret once per sign-in', async () => {
    const staff = await createActiveStaff(db, ['support'], 'enrol-once');
    const pending = await pendingSession(staff.email);
    const first = await adminPost(app, '/admin/auth/two-factor/enrol', undefined, pending);
    expect(first.statusCode).toBe(200);
    const second = await adminPost(app, '/admin/auth/two-factor/enrol', undefined, pending);
    expect(second.statusCode).toBe(409);
  });

  it('confirms a setup code only from the sign-in that created the secret', async () => {
    const staff = await createActiveStaff(db, ['support'], 'enrol-bound');
    const victim = await pendingSession(staff.email);
    const attacker = await pendingSession(staff.email);
    const victimSecret = await adminPost(app, '/admin/auth/two-factor/enrol', undefined, victim);
    expect(victimSecret.statusCode).toBe(200);
    const attackerSecret = await adminPost(
      app,
      '/admin/auth/two-factor/enrol',
      undefined,
      attacker,
    );
    expect(attackerSecret.statusCode).toBe(200);

    const secret = base32Decode(attackerSecret.json<{ secret: string }>().secret);
    const fromVictim = await adminPost(
      app,
      '/admin/auth/two-factor/enrol/confirm',
      { code: totpAt(secret, clock.now()) },
      victim,
    );
    expect(fromVictim.statusCode).toBe(409);
    const stored = await db.adminAuth.platformStaff.findUnique({
      where: { id: staff.id },
      select: { totpEnabledAt: true },
    });
    expect(stored?.totpEnabledAt).toBeNull();
  });
});

describe('the wall between customer and admin sessions', () => {
  let customerCookie: string;
  let organisationId: string;

  beforeAll(async () => {
    const tenant = await createTenant('wall');
    organisationId = tenant.organisationId;
    const signedIn = await acceptAndEnrol(app, clock, tenant.inviteUrl);
    customerCookie = signedIn.cookie;
  });

  const adminReads = () => [
    '/admin/auth/session',
    '/admin/tenants',
    `/admin/tenants/${organisationId}`,
    '/admin/plans',
    '/admin/flags',
    '/admin/flags/known',
    '/admin/staff',
    '/admin/audit',
  ];

  it('refuses a customer owner session on every admin read', async () => {
    for (const url of adminReads()) {
      const response = await get(app, url, customerCookie);
      expect(response.statusCode, url).toBe(401);
    }
  });

  it('refuses a customer owner session on every admin change, even from the admin origin', async () => {
    const changes = [
      ['/admin/tenants', tenantBody('wall-change')],
      [
        `/admin/tenants/${organisationId}/plan`,
        { planCode: 'np-growth-monthly', effect: 'now', reason: 'Attempted by a customer' },
      ],
      ['/admin/flags', { key: 'ai.x', enabled: false, reason: 'Attempted by a customer' }],
      [
        '/admin/staff/invite',
        {
          email: 'x@synthetic.invalid',
          name: 'X',
          roles: ['support'],
          reason: 'Attempted by a customer',
        },
      ],
    ] as const;
    for (const [url, payload] of changes) {
      const response = await adminPost(app, url, payload, customerCookie);
      expect(response.statusCode, url).toBe(401);
    }
  });

  it('refuses an admin session on customer routes', async () => {
    for (const url of ['/auth/session', '/members', '/audit-events']) {
      const response = await get(app, url, owner.cookie);
      expect(response.statusCode, url).toBe(401);
    }
  });

  it('refuses an admin change sent from the customer web app origin', async () => {
    const response = await post(
      app,
      '/admin/flags',
      {
        key: 'ai.x',
        enabled: false,
        reason: 'Sent from the wrong app',
      },
      owner.cookie,
    );
    expect(response.statusCode).toBe(403);
  });
});

describe('create tenant and the handoff to the owner', () => {
  it('reissues a pending owner invite, invalidates the old link and refuses another tenant', async () => {
    const tenant = await createTenant('owner-reissue');
    const reissued = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/reissue-owner-invite`,
      { reason: 'Initial invitation was not accepted for delivery' },
      owner.cookie,
    );
    expect(reissued.statusCode, reissued.body).toBe(200);
    const second = reissued.json<{ organisationId: string; inviteUrl: string }>();
    expect(second.organisationId).toBe(tenant.organisationId);
    expect(second.inviteUrl).not.toBe(tenant.inviteUrl);
    const old = await post(app, '/auth/accept-invite', {
      token: tokenFromInviteUrl(tenant.inviteUrl),
      name: 'Synthetic Person',
      password: SYNTHETIC_PASSWORD,
    });
    expect(old.statusCode).not.toBe(200);
    await acceptAndEnrol(app, clock, second.inviteUrl);
    const afterAcceptance = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/reissue-owner-invite`,
      { reason: 'Must not replace an active owner' },
      owner.cookie,
    );
    expect(afterAcceptance.statusCode).toBe(409);
  });
  it('creates the organisation, branch, subscription and an owner invite that works', async () => {
    const tenant = await createTenant('handoff');
    expect(tenant.inviteUrl).toMatch(/^http:\/\/localhost:5173\/accept-invite#token=/);

    const ownerSession = await acceptAndEnrol(app, clock, tenant.inviteUrl);
    const session = await get(app, '/auth/session', ownerSession.cookie);
    expect(session.json()).toMatchObject({
      organisation: { id: tenant.organisationId, name: 'Synthetic handoff' },
      role: 'owner',
    });

    const detail = await adminGet(`/admin/tenants/${tenant.organisationId}`, owner.cookie);
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      organisation: { id: tenant.organisationId, countryCode: 'NP' },
      owner: { name: 'Synthetic Person', email: tenant.body.ownerEmail, status: 'active' },
      branches: [{ name: 'Main branch' }],
      activeMemberCount: 1,
      subscription: { planCode: 'np-office-monthly', status: 'pilot', currency: 'NPR' },
      planChanges: [{ kind: 'initial', toPlanCode: 'np-office-monthly' }],
      adminActions: [{ action: 'tenant.create', staffId: owner.staffId }],
    });

    const audit = await get(app, '/audit-events?limit=100', ownerSession.cookie);
    const actions = audit
      .json<{ items: { action: string; actorKind: string }[] }>()
      .items.filter((event) => event.actorKind === 'platform_support')
      .map((event) => event.action);
    expect(actions).toEqual(
      expect.arrayContaining(['tenant.create', 'branch.create', 'member.invite']),
    );
  });

  it('undoes the organisation, subscription and plan change when the tenant side fails', async () => {
    const body = CreateTenantBodySchema.parse(tenantBody(`undone-${Date.now().toString()}`));
    const tenantSideFailure = new Error('Synthetic provisioning failure');

    await expect(
      db.admin.$transaction((transaction) =>
        createTenantRecords(transaction, body, {
          provisionNewTenant: () => Promise.reject(tenantSideFailure),
          staffId: owner.staffId,
          requestId: 'undone-request',
          now: clock.now(),
        }),
      ),
    ).rejects.toBe(tenantSideFailure);

    const left = await db.admin.organisation.findMany({
      where: { name: body.organisationName },
      select: { id: true },
    });
    expect(left).toEqual([]);
  });

  it('lists the tenant with its counts and finds it by name', async () => {
    const tenant = await createTenant(`searchable-${Date.now().toString()}`);
    const found = await adminGet(
      `/admin/tenants?search=${encodeURIComponent(tenant.body.organisationName)}`,
      owner.cookie,
    );
    expect(found.json()).toMatchObject({
      items: [
        {
          id: tenant.organisationId,
          planCode: 'np-office-monthly',
          subscriptionStatus: 'pilot',
          branchCount: 1,
          activeMemberCount: 0,
        },
      ],
    });
  });

  it('refuses a plan not priced in NPR: we bill only by NPR invoice', async () => {
    const plan = {
      code: 'synthetic-usd-monthly',
      name: 'Synthetic plan in another currency',
      priceMinorUnits: 100,
      currency: 'USD',
      interval: 'month' as const,
      includedSeats: null,
      includedFilesPerMonth: null,
      sourceNote: 'Synthetic, for tests only',
      active: true,
    };
    await db.admin.plan.upsert({
      where: { code: plan.code },
      create: plan,
      update: plan,
      select: { id: true },
    });
    const response = await adminPost(
      app,
      '/admin/tenants',
      tenantBody('wrong-currency', { planCode: plan.code }),
      owner.cookie,
    );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { message: 'This plan is not priced in NPR' } });
  });

  it('refuses a pilot without an end date', async () => {
    const response = await adminPost(
      app,
      '/admin/tenants',
      tenantBody('no-end', { pilotEndsOn: undefined }),
      owner.cookie,
    );
    expect(response.statusCode).toBe(400);
  });

  it('refuses create tenant to a support admin', async () => {
    const support = await signedInAdmin(app, db, clock, ['support']);
    const response = await adminPost(app, '/admin/tenants', tenantBody('support'), support.cookie);
    expect(response.statusCode).toBe(403);
  });
});

describe('plan and price changes', () => {
  it('writes the plan change, the admin audit event and the tenant copy, and the owner sees it', async () => {
    const tenant = await createTenant('plan');
    const ownerSession = await acceptAndEnrol(app, clock, tenant.inviteUrl);

    const changed = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/plan`,
      { planCode: 'np-growth-monthly', effect: 'now', reason: 'Owner asked to upgrade' },
      owner.cookie,
    );
    expect(changed.statusCode, changed.body).toBe(200);
    const { planChangeId } = changed.json<{ planChangeId: string }>();

    const stored = await db.admin.planChange.findMany({
      where: { orgId: tenant.organisationId, kind: 'plan' },
      select: {
        id: true,
        fromPlanCode: true,
        toPlanCode: true,
        reason: true,
        changedByStaffId: true,
      },
    });
    expect(stored).toEqual([
      {
        id: planChangeId,
        fromPlanCode: 'np-office-monthly',
        toPlanCode: 'np-growth-monthly',
        reason: 'Owner asked to upgrade',
        changedByStaffId: owner.staffId,
      },
    ]);

    const adminEvents = await db.admin.platformAuditEvent.findMany({
      where: { action: 'plan.change', targetId: tenant.organisationId },
      select: { staffId: true, reason: true },
    });
    expect(adminEvents).toEqual([{ staffId: owner.staffId, reason: 'Owner asked to upgrade' }]);

    const audit = await get(app, '/audit-events', ownerSession.cookie);
    expect(audit.statusCode).toBe(200);
    const copy = audit
      .json<{ items: Record<string, unknown>[] }>()
      .items.find((event) => event.action === 'plan.change');
    expect(copy).toMatchObject({
      resourceType: 'plan_change',
      resourceId: planChangeId,
      actorKind: 'platform_support',
      actorUserId: null,
    });
    expect(audit.body).not.toContain(owner.staffId);
    expect(audit.body).not.toContain('Owner asked to upgrade');
  });

  it('keeps the current plan until the next billing date when asked to', async () => {
    const tenant = await createTenant('later');
    const changed = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/plan`,
      {
        planCode: 'np-growth-monthly',
        effect: 'next_billing_date',
        reason: 'Downgrade at renewal',
      },
      owner.cookie,
    );
    expect(changed.statusCode).toBe(200);
    const detail = await adminGet(`/admin/tenants/${tenant.organisationId}`, owner.cookie);
    expect(detail.json()).toMatchObject({
      subscription: {
        planCode: 'np-office-monthly',
        planName: expect.any(String) as unknown,
        pendingPlanCode: 'np-growth-monthly',
        pendingPlanName: expect.any(String) as unknown,
      },
    });
    const history = detail.json<{
      planChanges: { kind: string; fromPlanName: string | null; toPlanName: string | null }[];
    }>().planChanges;
    expect(history.find((change) => change.kind === 'plan')).toMatchObject({
      fromPlanName: expect.any(String) as unknown,
      toPlanName: expect.any(String) as unknown,
    });
    expect(history.find((change) => change.kind === 'initial')).toMatchObject({
      fromPlanName: null,
      toPlanName: expect.any(String) as unknown,
    });
  });

  it('sets a custom price with an end date and extends a pilot, each copied to the tenant', async () => {
    const tenant = await createTenant('price');
    const priced = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/custom-price`,
      { priceMinorUnits: 600000, endsOn: '2099-12-31', reason: 'Founding partner terms' },
      owner.cookie,
    );
    expect(priced.statusCode, priced.body).toBe(200);
    const extended = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/extend-pilot`,
      { pilotEndsOn: '2099-03-31', reason: 'Owner travelling in January' },
      owner.cookie,
    );
    expect(extended.statusCode, extended.body).toBe(200);
    const detail = await adminGet(`/admin/tenants/${tenant.organisationId}`, owner.cookie);
    expect(detail.json()).toMatchObject({
      subscription: {
        customPriceMinorUnits: 600000,
        customPriceEndsAt: '2099-12-31T00:00:00.000Z',
        pilotEndsAt: '2099-03-31T00:00:00.000Z',
        nextBillingDate: '2099-03-31T00:00:00.000Z',
      },
    });
  });

  it('refuses a custom price to finance and a plan change to support', async () => {
    const tenant = await createTenant('roles');
    const finance = await signedInAdmin(app, db, clock, ['finance']);
    const support = await signedInAdmin(app, db, clock, ['support']);
    const price = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/custom-price`,
      { priceMinorUnits: 1, endsOn: '2099-12-31', reason: 'Not allowed for finance' },
      finance.cookie,
    );
    const plan = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/plan`,
      { planCode: 'np-growth-monthly', effect: 'now', reason: 'Not allowed for support' },
      support.cookie,
    );
    expect([price.statusCode, plan.statusCode]).toEqual([403, 403]);
  });

  it('refuses a change without a reason and writes nothing', async () => {
    const tenant = await createTenant('no-reason');
    const response = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/plan`,
      { planCode: 'np-growth-monthly', effect: 'now' },
      owner.cookie,
    );
    expect(response.statusCode).toBe(400);
    const changes = await db.admin.planChange.findMany({
      where: { orgId: tenant.organisationId, kind: 'plan' },
      select: { id: true },
    });
    expect(changes).toEqual([]);
  });

  it('answers not_found for an organisation that does not exist', async () => {
    const response = await adminPost(
      app,
      '/admin/tenants/0123456789abcdef01234567/plan',
      { planCode: 'np-growth-monthly', effect: 'now', reason: 'No such tenant' },
      owner.cookie,
    );
    expect(response.statusCode).toBe(404);
  });
});

describe('suspend and restore', () => {
  const suspend = (organisationId: string, cookie: string, reason = 'Invoice unpaid for 60 days') =>
    adminPost(app, `/admin/tenants/${organisationId}/suspend`, { reason }, cookie);
  const restore = (organisationId: string, cookie: string, reason = 'Invoice paid in full') =>
    adminPost(app, `/admin/tenants/${organisationId}/restore`, { reason }, cookie);
  const addBranch = (cookie: string) =>
    post(app, '/branches', { name: `Synthetic branch ${Date.now().toString()}` }, cookie);
  const errorCode = (response: LightMyRequestResponse) =>
    response.json<{ error?: { code: string } }>().error?.code;

  it('refuses changes by the suspended organisation only, keeps its reads open, and restores', async () => {
    const tenantA = await createTenant('suspend-a');
    const tenantB = await createTenant('suspend-b');
    const ownerA = await acceptAndEnrol(app, clock, tenantA.inviteUrl);
    const ownerB = await acceptAndEnrol(app, clock, tenantB.inviteUrl);

    const suspended = await suspend(tenantA.organisationId, owner.cookie);
    expect(suspended.statusCode, suspended.body).toBe(200);
    expect(suspended.json()).toEqual({
      organisationId: tenantA.organisationId,
      status: 'suspended',
    });

    const sessionA = await get(app, '/auth/session', ownerA.cookie);
    expect(sessionA.json()).toMatchObject({ organisationStatus: 'suspended' });
    const refused = await addBranch(ownerA.cookie);
    expect(refused.statusCode).toBe(403);
    expect(errorCode(refused)).toBe('organisation_suspended');
    expect((await get(app, '/branches', ownerA.cookie)).statusCode).toBe(200);
    const search = await post(app, '/students/search', { text: 'Synthetic' }, ownerA.cookie);
    expect(search.statusCode, search.body).toBe(200);

    // B is untouched: still active, still able to change its records.
    expect((await get(app, '/auth/session', ownerB.cookie)).json()).toMatchObject({
      organisationStatus: 'active',
    });
    expect((await addBranch(ownerB.cookie)).statusCode).toBe(200);
    const detailB = await adminGet(`/admin/tenants/${tenantB.organisationId}`, owner.cookie);
    expect(detailB.json()).toMatchObject({ organisation: { status: 'active' } });

    const restored = await restore(tenantA.organisationId, owner.cookie);
    expect(restored.statusCode, restored.body).toBe(200);
    expect((await addBranch(ownerA.cookie)).statusCode).toBe(200);
  });

  it('writes the admin audit events with the reason and copies them to the tenant only', async () => {
    const tenantA = await createTenant('suspend-audit-a');
    const tenantB = await createTenant('suspend-audit-b');
    const ownerA = await acceptAndEnrol(app, clock, tenantA.inviteUrl);
    const ownerB = await acceptAndEnrol(app, clock, tenantB.inviteUrl);
    expect((await suspend(tenantA.organisationId, owner.cookie)).statusCode).toBe(200);
    expect((await restore(tenantA.organisationId, owner.cookie)).statusCode).toBe(200);

    const adminEvents = await db.admin.platformAuditEvent.findMany({
      where: {
        targetId: tenantA.organisationId,
        action: { in: ['tenant.suspend', 'tenant.restore'] },
      },
      orderBy: { id: 'asc' },
      select: { action: true, staffId: true, reason: true },
    });
    expect(adminEvents).toEqual([
      { action: 'tenant.suspend', staffId: owner.staffId, reason: 'Invoice unpaid for 60 days' },
      { action: 'tenant.restore', staffId: owner.staffId, reason: 'Invoice paid in full' },
    ]);

    const supportActions = async (cookie: string) =>
      (await get(app, '/audit-events?limit=100', cookie))
        .json<{ items: { action: string; actorKind: string; resourceId: string }[] }>()
        .items.filter((event) => event.actorKind === 'platform_support')
        .map((event) => event.action);
    expect(await supportActions(ownerA.cookie)).toEqual(
      expect.arrayContaining(['tenant.suspend', 'tenant.restore']),
    );
    const actionsB = await supportActions(ownerB.cookie);
    expect(actionsB).not.toContain('tenant.suspend');
    expect(actionsB).not.toContain('tenant.restore');
  });

  it('answers conflict to suspending twice and to restoring an active organisation', async () => {
    const tenant = await createTenant('suspend-twice');
    expect((await restore(tenant.organisationId, owner.cookie)).statusCode).toBe(409);
    expect((await suspend(tenant.organisationId, owner.cookie)).statusCode).toBe(200);
    expect((await suspend(tenant.organisationId, owner.cookie)).statusCode).toBe(409);
  });

  it('lets finance suspend and refuses support', async () => {
    const tenant = await createTenant('suspend-roles');
    const finance = await signedInAdmin(app, db, clock, ['finance']);
    const support = await signedInAdmin(app, db, clock, ['support']);
    expect((await suspend(tenant.organisationId, support.cookie)).statusCode).toBe(403);
    expect((await suspend(tenant.organisationId, finance.cookie)).statusCode).toBe(200);
    expect((await restore(tenant.organisationId, support.cookie)).statusCode).toBe(403);
  });

  it('refuses a suspension without a reason, or with one over 500 characters', async () => {
    const tenant = await createTenant('suspend-reason');
    const missing = await adminPost(
      app,
      `/admin/tenants/${tenant.organisationId}/suspend`,
      {},
      owner.cookie,
    );
    expect(missing.statusCode).toBe(400);
    expect((await suspend(tenant.organisationId, owner.cookie, 'x'.repeat(501))).statusCode).toBe(
      400,
    );
    const detail = await adminGet(`/admin/tenants/${tenant.organisationId}`, owner.cookie);
    expect(detail.json()).toMatchObject({ organisation: { status: 'active' } });
  });

  it('answers not_found for an organisation that does not exist', async () => {
    const response = await suspend('0123456789abcdef01234567', owner.cookie);
    expect(response.statusCode).toBe(404);
  });

  it('refuses a customer session, even an owner', async () => {
    const tenant = await createTenant('suspend-customer');
    const customer = await acceptAndEnrol(app, clock, tenant.inviteUrl);
    expect((await suspend(tenant.organisationId, customer.cookie)).statusCode).toBe(401);
  });
});

describe('feature flags', () => {
  it('turns a feature off for one tenant with a kill switch, and isFeatureEnabled follows', async () => {
    const tenant = await createTenant('flags');
    const key = `ai.test_${Date.now().toString()}`;
    const global = await adminPost(
      app,
      '/admin/flags',
      { key, enabled: true, reason: 'Turn on for everyone' },
      owner.cookie,
    );
    expect(global.statusCode, global.body).toBe(200);
    expect(await isFeatureEnabled(db.global, key, tenant.organisationId)).toBe(true);

    const kill = await adminPost(
      app,
      '/admin/flags',
      {
        key,
        organisationId: tenant.organisationId,
        enabled: false,
        reason: 'Tenant asked to pause AI',
      },
      owner.cookie,
    );
    expect(kill.statusCode).toBe(200);
    expect(await isFeatureEnabled(db.global, key, tenant.organisationId)).toBe(false);

    const listed = await adminGet(
      `/admin/flags?organisationId=${tenant.organisationId}`,
      owner.cookie,
    );
    expect(listed.json()).toMatchObject({
      items: [{ key, scope: 'tenant', organisationId: tenant.organisationId, enabled: false }],
    });
    const detail = await adminGet(`/admin/tenants/${tenant.organisationId}`, owner.cookie);
    expect(detail.json()).toMatchObject({ flags: [{ key, enabled: false }] });
  });

  it('reports each known feature for one tenant, on only when everyone and the tenant are on', async () => {
    const tenant = await createTenant('known-flags');
    const url = `/admin/flags/known?organisationId=${tenant.organisationId}`;
    const before = await adminGet(url, owner.cookie);
    expect(before.statusCode, before.body).toBe(200);
    // One row per known flag, each off for a tenant that has no tenant flag.
    const listed = before
      .json<{ items: { key: string; tenant: boolean | null; effective: boolean }[] }>()
      .items.map(({ key, tenant: own, effective }) => ({ key, tenant: own, effective }));
    expect(listed).toEqual(
      KNOWN_FEATURE_FLAGS.map(({ key }) => ({ key, tenant: null, effective: false })),
    );

    const turnOn = await adminPost(
      app,
      '/admin/flags',
      {
        key: AI_DOCUMENT_READING_FLAG,
        organisationId: tenant.organisationId,
        enabled: true,
        reason: 'Pilot tenant for document reading',
      },
      owner.cookie,
    );
    expect(turnOn.statusCode, turnOn.body).toBe(200);
    const after = (await adminGet(url, owner.cookie)).json<{
      items: { key: string; global: boolean | null; tenant: boolean | null; effective: boolean }[];
    }>();
    const reading = after.items.find((item) => item.key === AI_DOCUMENT_READING_FLAG);
    expect(reading?.tenant).toBe(true);
    // Other test files switch the global flag, so the effective value is checked against it.
    expect(reading?.effective).toBe(reading?.global === true);
  });

  it('answers not_found for known flags of an organisation that does not exist', async () => {
    const response = await adminGet(
      '/admin/flags/known?organisationId=000000000000000000000000',
      owner.cookie,
    );
    expect(response.statusCode).toBe(404);
  });
});

describe('admin users', () => {
  it('invites an admin who accepts, enrols two-factor in the same step, and can work', async () => {
    const invited = await adminPost(
      app,
      '/admin/staff/invite',
      {
        email: `invitee-${Date.now().toString()}@synthetic.invalid`,
        name: 'Synthetic Invitee',
        roles: ['support'],
        reason: 'New support hire',
      },
      owner.cookie,
    );
    expect(invited.statusCode, invited.body).toBe(200);
    const { inviteUrl, staffId } = invited.json<{ inviteUrl: string; staffId: string }>();
    expect(inviteUrl).toMatch(/^http:\/\/localhost:5174\/accept-invite#token=/);

    const accepted = await adminPost(app, '/admin/auth/accept-invite', {
      token: tokenFromInviteUrl(inviteUrl),
      name: 'Synthetic Invitee',
      password: SYNTHETIC_PASSWORD,
    });
    expect(accepted.json()).toEqual({ next: 'enrol_two_factor' });
    const pending = adminCookieFrom(accepted);
    expect((await adminGet('/admin/tenants', pending)).statusCode).toBe(401);
    const enrolled = await enrolFromPending(app, clock, pending);
    expect((await adminGet('/admin/tenants', enrolled.cookie)).statusCode).toBe(200);

    const replay = await adminPost(app, '/admin/auth/accept-invite', {
      token: tokenFromInviteUrl(inviteUrl),
      name: 'Synthetic Invitee',
      password: SYNTHETIC_PASSWORD,
    });
    expect(replay.statusCode).toBe(404);

    const deactivated = await adminPost(
      app,
      `/admin/staff/${staffId}/deactivate`,
      { reason: 'Left the company' },
      owner.cookie,
    );
    expect(deactivated.statusCode).toBe(200);
    expect((await adminGet('/admin/tenants', enrolled.cookie)).statusCode).toBe(401);
  });

  it('ends sessions on a role change', async () => {
    const staff = await signedInAdmin(app, db, clock, ['support']);
    const changed = await adminPost(
      app,
      `/admin/staff/${staff.staffId}/roles`,
      { roles: ['finance'], reason: 'Moved to finance' },
      owner.cookie,
    );
    expect(changed.statusCode).toBe(200);
    expect((await adminGet('/admin/auth/session', staff.cookie)).statusCode).toBe(401);
  });

  it('does not let a platform owner remove their own owner role', async () => {
    const response = await adminPost(
      app,
      `/admin/staff/${owner.staffId}/roles`,
      { roles: ['support'], reason: 'Trying to step down' },
      owner.cookie,
    );
    expect(response.statusCode).toBe(409);
  });
});

describe('admin audit', () => {
  it('lists actions filtered by staff and action, and has no way to change them', async () => {
    const filtered = await adminGet(
      `/admin/audit?staffId=${owner.staffId}&action=tenant.create`,
      owner.cookie,
    );
    expect(filtered.statusCode).toBe(200);
    const items = filtered.json<{ items: { staffId: string; action: string }[] }>().items;
    expect(items.length).toBeGreaterThan(0);
    expect(
      items.every((item) => item.staffId === owner.staffId && item.action === 'tenant.create'),
    ).toBe(true);

    const eventId = filtered.json<{ items: { id: string }[] }>().items[0]?.id ?? '';
    for (const method of ['DELETE', 'PUT', 'PATCH', 'POST'] as const) {
      const response = await app.inject({
        method,
        url: `/api/admin/audit/${eventId}`,
        headers: { ...FROM_ADMIN, cookie: owner.cookie },
        payload: { reason: 'Trying to edit history' },
      });
      expect(response.statusCode, method).toBe(404);
    }
  });
});

describe('the admin database client on the real database', () => {
  it('refuses tenant activity models it does not list', async () => {
    const client = db.admin as unknown as Record<
      string,
      { findMany: (args: object) => Promise<unknown> }
    >;
    for (const model of ['auditEvent', 'session']) {
      await expect(client[model]?.findMany({ select: { id: true } })).rejects.toThrow(
        TenantScopeError,
      );
    }
  });

  it('refuses reading a staff password hash', async () => {
    await expect(
      db.admin.platformStaff.findMany({ select: { id: true, passwordHash: true } }),
    ).rejects.toThrow(TenantScopeError);
  });
});
