import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../../platform/audit/audit';
import {
  MAX_HANDOFF_ATTEMPTS,
  SUPPORT_HANDOFF_LIFETIME_MS,
} from '../../platform/auth/support-session';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  adminPost,
  buildAdminApp,
  signedInAdmin,
  tenantBody,
  type AdminSignedIn,
} from '../../test/admin-harness';
import {
  acceptAndEnrol,
  FROM_WEB_APP,
  get,
  post,
  sessionCookieFrom,
  TestClock,
  WEB_ORIGIN,
  type SignedIn,
} from '../../test/auth-harness';

/**
 * Support sessions end to end on a real MongoDB (docs/12-platform-admin.md,
 * "Support sessions"): support asks, the owner approves, support opens the
 * session with the one-time code, reads the staff app in that organisation
 * only, every request audited there, cannot change anything, and loses
 * access the moment the owner ends it.
 */

let db: Database;
let app: FastifyInstance;
let clock: TestClock;
let platformOwner: AdminSignedIn & { staffId: string };
let support: AdminSignedIn & { staffId: string };

const REASON = 'Owner asked why the checklist is empty';
const MINUTE_MS = 60_000;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  clock = new TestClock();
  app = await buildAdminApp(db, clock);
  platformOwner = await signedInAdmin(app, db, clock, ['platform_owner']);
  support = await signedInAdmin(app, db, clock, ['support']);
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

interface Tenant {
  orgId: string;
  owner: SignedIn;
}

async function createTenant(target: FastifyInstance, targetClock: TestClock, label: string) {
  const created = await adminPost(
    target,
    '/admin/tenants',
    tenantBody(label),
    platformOwner.cookie,
  );
  expect(created.statusCode, created.body).toBe(200);
  const { organisationId, inviteUrl } = created.json<{
    organisationId: string;
    inviteUrl: string;
  }>();
  const owner = await acceptAndEnrol(target, targetClock, inviteUrl, syntheticAddress());
  return { orgId: organisationId, owner };
}

const base = (orgId: string) => `/admin/tenants/${orgId}/support-requests`;
const errorCode = (response: LightMyRequestResponse) =>
  response.json<{ error?: { code: string } }>().error?.code;

async function askForAccess(
  orgId: string,
  cookie = support.cookie,
  target = app,
  durationMinutes = 60,
): Promise<string> {
  const asked = await adminPost(target, base(orgId), { reason: REASON, durationMinutes }, cookie);
  expect(asked.statusCode, asked.body).toBe(200);
  return asked.json<{ requestId: string }>().requestId;
}

const decide = (tenant: Tenant, requestId: string, verb: string, target = app) =>
  post(target, `/support-access-requests/${requestId}/${verb}`, undefined, tenant.owner.cookie);

async function openCode(
  orgId: string,
  requestId: string,
  cookie = support.cookie,
  target = app,
): Promise<LightMyRequestResponse> {
  return adminPost(
    target,
    `${base(orgId)}/${requestId}/open`,
    { reason: 'Looking at the checklist now' },
    cookie,
  );
}

/** Types the code into the staff app, from its own address so earlier tests' limits do not count. */
function enterCode(code: string, target = app, remoteAddress = syntheticAddress()) {
  return target.inject({
    method: 'POST',
    url: '/api/auth/support-session',
    headers: FROM_WEB_APP,
    remoteAddress,
    payload: { code },
  });
}

function syntheticAddress(): string {
  const [a = 0, b = 0, c = 0] = randomBytes(3);
  return `10.${String(a)}.${String(b)}.${String(c)}`;
}

/** Support asks, the owner approves, support opens and types the code: a staff app cookie. */
async function supportSessionIn(
  tenant: Tenant,
  target = app,
): Promise<{ requestId: string; cookie: string }> {
  const requestId = await askForAccess(tenant.orgId, support.cookie, target);
  expect((await decide(tenant, requestId, 'approve', target)).statusCode).toBe(200);
  const opened = await openCode(tenant.orgId, requestId, support.cookie, target);
  expect(opened.statusCode, opened.body).toBe(200);
  const started = await enterCode(opened.json<{ code: string }>().code, target);
  expect(started.statusCode, started.body).toBe(200);
  return { requestId, cookie: sessionCookieFrom(started) };
}

interface StoredEvent {
  action: string;
  actorKind: string | null;
  actorUserId: string;
  resourceType: string;
  resourceId: string;
}

/** Every audit event of one organisation, read through the tenant client in that organisation. */
function auditOf(orgId: string): Promise<StoredEvent[]> {
  const reader = {
    userId: PLATFORM_SUPPORT_ACTOR_ID,
    orgId,
    role: 'owner' as const,
    branchIds: [],
  };
  return runWithContext({ requestId: 'test-audit-read', actor: reader }, () =>
    db.tenant.auditEvent.findMany({
      orderBy: { id: 'asc' },
      select: {
        action: true,
        actorKind: true,
        actorUserId: true,
        resourceType: true,
        resourceId: true,
      },
    }),
  );
}

const MISSING_STUDENT_ID = 'ffffffffffffffffffffff01';

describe('a support session from request to end', () => {
  it('reads the staff app in that organisation only, audited, read only, until the owner ends it', async () => {
    const tenantA = await createTenant(app, clock, 'support-loop-a');
    const tenantB = await createTenant(app, clock, 'support-loop-b');

    const requestId = await askForAccess(tenantA.orgId);
    const ownerView = await get(app, '/support-access-requests', tenantA.owner.cookie);
    expect(ownerView.json()).toMatchObject({
      items: [{ id: requestId, reason: REASON, durationMinutes: 60, state: 'requested' }],
    });
    expect(ownerView.body).not.toContain(support.staffId);

    expect((await decide(tenantA, requestId, 'approve')).statusCode).toBe(200);
    const opened = await openCode(tenantA.orgId, requestId);
    expect(opened.statusCode, opened.body).toBe(200);
    const { code, signInUrl } = opened.json<{ code: string; signInUrl: string }>();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(signInUrl).toBe(`${WEB_ORIGIN}/support/sign-in`);

    const started = await enterCode(code);
    expect(started.statusCode, started.body).toBe(200);
    const cookie = sessionCookieFrom(started);

    const session = await get(app, '/auth/session', cookie);
    expect(session.json()).toMatchObject({
      user: { name: 'Admissions OS support' },
      organisation: { id: tenantA.orgId },
      organisations: [{ id: tenantA.orgId }],
      support: { accessEndsAt: expect.any(String) as unknown },
    });
    expect(session.body).not.toContain(support.staffId);

    const students = await get(app, '/students', cookie);
    expect(students.statusCode, students.body).toBe(200);
    const search = await post(app, '/students/search', { text: 'Synthetic' }, cookie);
    expect(search.statusCode, search.body).toBe(200);
    // An ID that names no student: the read is refused as not found but still audited with its ID.
    const missingStudent = await get(app, `/students/${MISSING_STUDENT_ID}`, cookie);
    expect(missingStudent.statusCode).toBe(404);

    const change = await post(app, '/branches', { name: 'Synthetic support branch' }, cookie);
    expect(change.statusCode).toBe(403);
    expect(errorCode(change)).toBe('support_read_only');

    const eventsA = await auditOf(tenantA.orgId);
    const reads = eventsA.filter((event) => event.action === 'support.read');
    expect(reads.map((event) => event.resourceId)).toEqual(
      expect.arrayContaining([
        'GET /auth/session',
        'GET /students',
        'POST /students/search',
        `GET /students/:studentId studentId=${MISSING_STUDENT_ID}`,
      ]),
    );
    expect(
      reads.every(
        (event) =>
          event.actorKind === 'platform_support' && event.actorUserId === PLATFORM_SUPPORT_ACTOR_ID,
      ),
    ).toBe(true);
    const refusals = eventsA.filter((event) => event.action === 'support.refused');
    expect(refusals.map((event) => [event.resourceId, event.actorKind])).toEqual([
      ['POST /branches', 'platform_support'],
    ]);
    expect(JSON.stringify(refusals)).not.toContain('Synthetic support branch');
    expect(eventsA.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        'support.request',
        'support.approve',
        'support.issue_code',
        'support.session_open',
        'student.search',
      ]),
    );
    expect(JSON.stringify(eventsA)).not.toContain(support.staffId);
    const eventsB = await auditOf(tenantB.orgId);
    expect(eventsB.some((event) => event.action.startsWith('support.'))).toBe(false);

    expect((await decide(tenantA, requestId, 'end')).statusCode).toBe(200);
    expect((await get(app, '/students', cookie)).statusCode).toBe(401);
    const sessionRow = await db.global.session.findFirst({
      where: { supportAccessRequestId: requestId, twoFactorVerifiedAt: { not: null } },
      select: { revokedAt: true },
    });
    expect(sessionRow?.revokedAt).not.toBeNull();
  });

  it('keeps support out of another organisation’s records', async () => {
    const tenantA = await createTenant(app, clock, 'support-wall-a');
    const tenantB = await createTenant(app, clock, 'support-wall-b');
    const branchB = await post(
      app,
      '/branches',
      { name: 'Synthetic B branch' },
      tenantB.owner.cookie,
    );
    expect(branchB.statusCode, branchB.body).toBe(200);
    const branchBId = branchB.json<{ id: string }>().id;

    const { cookie } = await supportSessionIn(tenantA);
    const branches = await get(app, '/branches', cookie);
    expect(branches.statusCode).toBe(200);
    expect(branches.body).not.toContain(branchBId);
    expect(branches.body).not.toContain('Synthetic B branch');
  });

  it('writes the admin audit events with our staff member and the reason', async () => {
    const tenant = await createTenant(app, clock, 'support-admin-audit');
    const { requestId } = await supportSessionIn(tenant);
    const ended = await adminPost(
      app,
      `${base(tenant.orgId)}/${requestId}/end`,
      { reason: 'Finished looking at the checklist' },
      support.cookie,
    );
    expect(ended.statusCode, ended.body).toBe(200);
    const events = await db.admin.platformAuditEvent.findMany({
      where: { targetType: 'organisation', targetId: tenant.orgId, action: { in: ADMIN_ACTIONS } },
      orderBy: { id: 'asc' },
      select: { action: true, staffId: true, reason: true },
    });
    expect(events).toEqual([
      { action: 'support.request', staffId: support.staffId, reason: REASON },
      {
        action: 'support.issue_code',
        staffId: support.staffId,
        reason: 'Looking at the checklist now',
      },
      { action: 'support.session_open', staffId: support.staffId, reason: null },
      {
        action: 'support.end',
        staffId: support.staffId,
        reason: 'Finished looking at the checklist',
      },
    ]);
    const tenantEvents = await auditOf(tenant.orgId);
    expect(tenantEvents.filter((event) => event.action === 'support.end')).toEqual([
      expect.objectContaining({ actorKind: 'platform_support', resourceId: requestId }),
    ]);
  });
});

const ADMIN_ACTIONS = [
  'support.request',
  'support.issue_code',
  'support.session_open',
  'support.end',
];

describe('the one-time code', () => {
  it('works once', async () => {
    const tenant = await createTenant(app, clock, 'support-code-once');
    const requestId = await askForAccess(tenant.orgId);
    await decide(tenant, requestId, 'approve');
    const { code } = (await openCode(tenant.orgId, requestId)).json<{ code: string }>();
    expect((await enterCode(code)).statusCode).toBe(200);
    const again = await enterCode(code);
    expect(again.statusCode).toBe(401);
    expect(again.cookies).toEqual([]);
  });

  it('is refused in a browser where a member is signed in, and still works after they sign out', async () => {
    const tenant = await createTenant(app, clock, 'support-code-member');
    const requestId = await askForAccess(tenant.orgId);
    await decide(tenant, requestId, 'approve');
    const { code } = (await openCode(tenant.orgId, requestId)).json<{ code: string }>();
    const refused = await app.inject({
      method: 'POST',
      url: '/api/auth/support-session',
      headers: { ...FROM_WEB_APP, cookie: tenant.owner.cookie },
      remoteAddress: syntheticAddress(),
      payload: { code },
    });
    expect(refused.json()).toMatchObject({ error: { code: 'member_session_active' } });
    expect(refused.cookies).toEqual([]);
    expect((await get(app, '/auth/session', tenant.owner.cookie)).statusCode).toBe(200);
    expect((await enterCode(code)).statusCode).toBe(200);
  });

  it('stops working after two minutes', async () => {
    const localClock = new TestClock();
    const localApp = await buildAdminApp(db, localClock);
    const localSupport = await signedInAdmin(localApp, db, localClock, ['support']);
    const tenant = await createTenant(localApp, localClock, 'support-code-expiry');
    const requestId = await askForAccess(tenant.orgId, localSupport.cookie, localApp);
    await decide(tenant, requestId, 'approve', localApp);
    const opened = await openCode(tenant.orgId, requestId, localSupport.cookie, localApp);
    localClock.advance(SUPPORT_HANDOFF_LIFETIME_MS + 1000);
    const late = await enterCode(opened.json<{ code: string }>().code, localApp);
    expect(late.statusCode).toBe(401);
    await localApp.close();
  });

  it(`stops working after ${String(MAX_HANDOFF_ATTEMPTS)} wrong codes, even the right one`, async () => {
    const tenant = await createTenant(app, clock, 'support-code-wrong');
    const requestId = await askForAccess(tenant.orgId);
    await decide(tenant, requestId, 'approve');
    const { code } = (await openCode(tenant.orgId, requestId)).json<{ code: string }>();
    const selector = code.slice(0, 4);
    const wrong = `${selector}-${code.endsWith('A') ? 'BBBB-BBBB' : 'AAAA-AAAA'}`;
    const attempts = Array.from({ length: MAX_HANDOFF_ATTEMPTS }, () => enterCode(wrong));
    const responses = await Promise.all(attempts);
    expect(responses.every((response) => response.statusCode === 401)).toBe(true);
    expect((await enterCode(code)).statusCode).toBe(401);
  });

  it('limits one address to five codes a minute', async () => {
    const address = syntheticAddress();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await enterCode('ZZZZ-ZZZZ-ZZZZ', app, address)).statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('is opened only by the staff member who asked', async () => {
    const tenant = await createTenant(app, clock, 'support-code-staff');
    const requestId = await askForAccess(tenant.orgId);
    await decide(tenant, requestId, 'approve');
    const colleague = await signedInAdmin(app, db, clock, ['support']);
    const refused = await openCode(tenant.orgId, requestId, colleague.cookie);
    expect(refused.statusCode).toBe(403);
    const byOwner = await openCode(tenant.orgId, requestId, platformOwner.cookie);
    expect(byOwner.statusCode).toBe(403);
  });

  it('is not given for a request that is waiting or denied', async () => {
    const tenant = await createTenant(app, clock, 'support-code-denied');
    const requestId = await askForAccess(tenant.orgId);
    expect((await openCode(tenant.orgId, requestId)).statusCode).toBe(409);
    expect((await decide(tenant, requestId, 'deny')).statusCode).toBe(200);
    expect((await openCode(tenant.orgId, requestId)).statusCode).toBe(409);
  });
});

describe('when support access ends', () => {
  it('signs support out when the approved time runs out', async () => {
    const localClock = new TestClock();
    const localApp = await buildAdminApp(db, localClock);
    const tenant = await createTenant(localApp, localClock, 'support-expiry');
    const localSupport = await signedInAdmin(localApp, db, localClock, ['support']);
    const requestId = await askForAccess(tenant.orgId, localSupport.cookie, localApp, 15);
    await decide(tenant, requestId, 'approve', localApp);
    const opened = await openCode(tenant.orgId, requestId, localSupport.cookie, localApp);
    const started = await enterCode(opened.json<{ code: string }>().code, localApp);
    const cookie = sessionCookieFrom(started);
    expect((await get(localApp, '/students', cookie)).statusCode).toBe(200);
    localClock.advance(15 * MINUTE_MS + 1000);
    expect((await get(localApp, '/students', cookie)).statusCode).toBe(401);
    await localApp.close();
  });

  it('signs support out when support ends it from the admin portal', async () => {
    const tenant = await createTenant(app, clock, 'support-end-admin');
    const { requestId, cookie } = await supportSessionIn(tenant);
    const ended = await adminPost(
      app,
      `${base(tenant.orgId)}/${requestId}/end`,
      { reason: 'Finished looking at the checklist' },
      support.cookie,
    );
    expect(ended.statusCode).toBe(200);
    expect((await get(app, '/students', cookie)).statusCode).toBe(401);
    const list = await get(app, '/support-access-requests', tenant.owner.cookie);
    expect(list.json()).toMatchObject({ items: [{ state: 'ended', endedBy: 'support' }] });
  });

  it('tells only the browser holding the ended session that support access ended', async () => {
    const tenant = await createTenant(app, clock, 'support-ended-reason');
    const { requestId, cookie } = await supportSessionIn(tenant);
    expect((await decide(tenant, requestId, 'end')).statusCode).toBe(200);
    const withCookie = await get(app, '/auth/session', cookie);
    expect(withCookie.statusCode).toBe(401);
    expect(withCookie.json()).toMatchObject({ error: { code: 'support_session_ended' } });
    const withoutCookie = await get(app, '/auth/session', undefined);
    expect(withoutCookie.json()).toMatchObject({ error: { code: 'unauthenticated' } });
    const unknownCookie = await get(app, '/auth/session', cookie.replace(/=[^;]*/, '=synthetic'));
    expect(unknownCookie.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('lets support sign out, audited on both sides', async () => {
    const tenant = await createTenant(app, clock, 'support-sign-out');
    const { cookie } = await supportSessionIn(tenant);
    const signedOut = await post(app, '/auth/sign-out', undefined, cookie);
    expect(signedOut.statusCode).toBe(200);
    expect((await get(app, '/students', cookie)).statusCode).toBe(401);
    const actions = (await auditOf(tenant.orgId)).map((event) => event.action);
    expect(actions).toContain('support.session_sign_out');
  });
});

describe('the owner’s routes across organisations', () => {
  it('answer not_found to the owner of another organisation, and list only their own', async () => {
    const tenantA = await createTenant(app, clock, 'support-iso-a');
    const tenantB = await createTenant(app, clock, 'support-iso-b');
    const requestId = await askForAccess(tenantA.orgId);

    const listB = await get(app, '/support-access-requests', tenantB.owner.cookie);
    expect(listB.json()).toEqual({ items: [], nextCursor: null });
    for (const verb of ['approve', 'deny', 'end']) {
      const response = await decide(tenantB, requestId, verb);
      expect(response.statusCode, verb).toBe(404);
    }

    expect((await decide(tenantA, requestId, 'approve')).statusCode).toBe(200);
    expect((await decide(tenantB, requestId, 'end')).statusCode).toBe(404);
    const listA = await get(app, '/support-access-requests', tenantA.owner.cookie);
    expect(listA.json()).toMatchObject({ items: [{ id: requestId, state: 'active' }] });
  });
});

describe('the owner’s count of waiting requests', () => {
  const waitingOf = async (tenant: Tenant) =>
    (await get(app, '/auth/session', tenant.owner.cookie)).json<{
      waitingSupportRequests?: number;
    }>().waitingSupportRequests;

  it('counts only the owner’s own organisation, and drops once decided', async () => {
    const tenantA = await createTenant(app, clock, 'support-wait-a');
    const tenantB = await createTenant(app, clock, 'support-wait-b');
    expect(await waitingOf(tenantA)).toBe(0);
    const requestId = await askForAccess(tenantA.orgId);

    expect(await waitingOf(tenantA)).toBe(1);
    expect(await waitingOf(tenantB)).toBe(0);

    expect((await decide(tenantA, requestId, 'deny')).statusCode).toBe(200);
    expect(await waitingOf(tenantA)).toBe(0);
  });
});

describe('asking for access', () => {
  it('allows one open request per organisation', async () => {
    const tenant = await createTenant(app, clock, 'support-one-open');
    const requestId = await askForAccess(tenant.orgId);
    const second = await adminPost(
      app,
      base(tenant.orgId),
      { reason: REASON, durationMinutes: 30 },
      support.cookie,
    );
    expect(second.statusCode).toBe(409);
    await decide(tenant, requestId, 'deny');
    await askForAccess(tenant.orgId);
  });

  it('refuses finance, a length over four hours and a short reason', async () => {
    const tenant = await createTenant(app, clock, 'support-ask-refused');
    const finance = await signedInAdmin(app, db, clock, ['finance']);
    const asks = await Promise.all([
      adminPost(app, base(tenant.orgId), { reason: REASON, durationMinutes: 60 }, finance.cookie),
      adminPost(app, base(tenant.orgId), { reason: REASON, durationMinutes: 241 }, support.cookie),
      adminPost(
        app,
        base(tenant.orgId),
        { reason: 'Too short', durationMinutes: 60 },
        support.cookie,
      ),
    ]);
    expect(asks.map((response) => response.statusCode)).toEqual([403, 400, 400]);
    const list = await get(app, base(tenant.orgId), support.cookie);
    expect(list.json()).toEqual({ items: [], nextCursor: null });
  });

  it('refuses a customer session, even an owner', async () => {
    const tenant = await createTenant(app, clock, 'support-ask-customer');
    const asked = await adminPost(
      app,
      base(tenant.orgId),
      { reason: REASON, durationMinutes: 60 },
      tenant.owner.cookie,
    );
    expect(asked.statusCode).toBe(401);
  });
});
