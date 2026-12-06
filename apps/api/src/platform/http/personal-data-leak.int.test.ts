import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import {
  adminCookieFrom,
  adminPost,
  buildAdminApp,
  createActiveStaff,
  enrolFromPending,
  tenantBody,
} from '../../test/admin-harness';
import {
  buildAuthApp,
  get,
  post,
  SYNTHETIC_PASSWORD,
  TestClock,
  tokenFromInviteUrl,
} from '../../test/auth-harness';
import { captureLogs, type CapturedLogger } from '../../test/log-capture';
import { findSyntheticData, SYNTHETIC } from '../../test/synthetic';
import type { Actor } from '../context';
import { createDatabase, type Database } from '../db/database';
import { createErrorReporter, type ScrubbedError } from '../error-report';
import { buildApp } from './app';
import { healthRoute } from './health';
import { tenantRoute } from './route';

/**
 * The Phase 1 exit test: a synthetic passport number sent every way a client
 * can send it must not appear in any log line. The app runs with the real
 * pipeline, the real database and the production logger at its most verbose level.
 */

let app: FastifyInstance;
let db: Database;
let logs: CapturedLogger;
/** What an error-tracking service such as PostHog would receive. */
const trackedErrors: ScrubbedError[] = [];

const WEB_ORIGIN = 'http://localhost:5173';

const studentInput = z.strictObject({ passportNumber: z.string().length(9) });

const echoRoute = tenantRoute({
  method: 'POST',
  url: '/students/check',
  action: 'organisation.read',
  input: { body: studentInput },
  output: z.object({ ok: z.boolean() }),
  audit: { action: 'student.check', resource: () => ({ type: 'student', id: 'none' }) },
  handler: () => Promise.resolve({ ok: true }),
});

/** A bug that puts a passport number into an error, the way a failed lookup or a driver error can. */
class SyntheticDriverError extends Error {
  readonly code = 'P2002';
  readonly meta = { target: ['passportNumber'], value: SYNTHETIC.passportNumber };
}

const failingRoutes = [
  tenantRoute({
    method: 'GET',
    url: '/students/fail-with-message',
    action: 'organisation.read',
    output: z.object({ ok: z.boolean() }),
    handler: () =>
      Promise.reject(new Error(`No student with passport ${SYNTHETIC.passportNumber}`)),
  }),
  tenantRoute({
    method: 'GET',
    url: '/students/fail-with-driver-error',
    action: 'organisation.read',
    output: z.object({ ok: z.boolean() }),
    handler: () =>
      Promise.reject(new SyntheticDriverError(`Unique failed on ${SYNTHETIC.passportNumber}`)),
  }),
  tenantRoute({
    method: 'GET',
    url: '/students/fail-with-cause',
    action: 'organisation.read',
    output: z.object({ ok: z.boolean() }),
    handler: () =>
      Promise.reject(
        new Error('Lookup failed', { cause: new Error(`passport ${SYNTHETIC.passportNumber}`) }),
      ),
  }),
];

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  const organisation = await db.global.organisation.create({
    data: { name: 'Synthetic leak test', slug: `leak-${Date.now().toString()}`, countryCode: 'NP' },
    select: { id: true },
  });
  const actor: Actor = {
    userId: '0123456789abcdef01234567',
    orgId: organisation.id,
    role: 'owner',
    branchIds: [],
  };
  logs = captureLogs('trace');
  app = await buildApp({
    env: { WEB_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: logs.logger,
    db,
    resolveSession: () => Promise.resolve(actor),
    routes: [healthRoute, echoRoute, ...failingRoutes],
    reportError: createErrorReporter([
      (fault) => {
        trackedErrors.push(fault);
        return Promise.resolve();
      },
    ]),
  });
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

const passport = SYNTHETIC.passportNumber;

describe('a passport number never reaches the logs', () => {
  it.each([
    ['in the query string', { method: 'GET', url: `/api/health?passport=${passport}` }],
    ['in the path of an unknown route', { method: 'GET', url: `/api/students/${passport}` }],
    ['in a header', { method: 'GET', url: '/api/health', headers: { 'x-passport': passport } }],
    ['in a cookie', { method: 'GET', url: '/api/health', headers: { cookie: `p=${passport}` } }],
    [
      'in a body that fails validation',
      {
        method: 'POST',
        url: '/api/students/check',
        headers: { origin: WEB_ORIGIN },
        payload: { passportNumber: passport },
      },
    ],
    [
      'in an unknown body field',
      {
        method: 'POST',
        url: '/api/students/check',
        headers: { origin: WEB_ORIGIN },
        payload: { other: passport },
      },
    ],
    [
      'in a body that is not JSON',
      {
        method: 'POST',
        url: '/api/students/check',
        payload: `{"passportNumber": "${passport}"`,
        headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      },
    ],
  ] as const)('when sent %s', async (_where, request) => {
    logs.lines.length = 0;
    const response = await app.inject(request);
    expect(findSyntheticData(response.body)).toBeUndefined();
    expect(logs.lines.length).toBeGreaterThan(0);
    expect(findSyntheticData(logs.lines.join('\n'))).toBeUndefined();
  });
});

describe('an unexpected error never carries a passport number into the logs or error tracking', () => {
  it.each([
    ['in its message', '/api/students/fail-with-message'],
    ['in driver metadata', '/api/students/fail-with-driver-error'],
    ['in its cause', '/api/students/fail-with-cause'],
  ])('when the passport number is %s', async (_where, url) => {
    logs.lines.length = 0;
    trackedErrors.length = 0;
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(500);
    expect(findSyntheticData(response.body)).toBeUndefined();
    const logged = logs.lines.join('\n');
    expect(logged).toContain('unhandled error');
    expect(findSyntheticData(logged)).toBeUndefined();
    expect(trackedErrors).toHaveLength(1);
    expect(findSyntheticData(JSON.stringify(trackedErrors))).toBeUndefined();
  });
});

describe('sign-in details never reach the logs', () => {
  // A password is personal and secret. It is synthetic and obviously so.
  const password = 'SYNTHETIC-PASSWORD-LEAK-000';
  let authApp: FastifyInstance;
  let authLogs: CapturedLogger;

  beforeAll(async () => {
    const organisation = await db.global.organisation.create({
      data: {
        name: 'Synthetic sign-in leak test',
        slug: `leak-auth-${Date.now().toString()}`,
        countryCode: 'NP',
      },
      select: { id: true },
    });
    const owner: Actor = {
      userId: '0123456789abcdef01234567',
      orgId: organisation.id,
      role: 'owner',
      branchIds: [],
    };
    authLogs = captureLogs('trace');
    authApp = await buildAuthApp(db, new TestClock(), {
      logger: authLogs.logger,
      resolveSession: () => Promise.resolve(owner),
    });
  });

  afterAll(async () => {
    await authApp.close();
  });

  function expectNothingLogged(): void {
    const logged = authLogs.lines.join('\n');
    expect(authLogs.lines.length).toBeGreaterThan(0);
    expect(findSyntheticData(logged)).toBeUndefined();
    expect(logged).not.toContain(password);
  }

  it('through invite, accept-invite and sign-in, right and wrong', async () => {
    authLogs.lines.length = 0;
    const invited = await post(authApp, '/members/invite', {
      email: SYNTHETIC.email,
      name: SYNTHETIC.studentName,
      role: 'counsellor',
      branchIds: [],
    });
    expect(invited.statusCode).toBe(200);
    const accepted = await post(authApp, '/auth/accept-invite', {
      token: tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl),
      name: SYNTHETIC.studentName,
      password,
    });
    const signedIn = await post(authApp, '/auth/sign-in', { email: SYNTHETIC.email, password });
    const wrong = await post(authApp, '/auth/sign-in', {
      email: SYNTHETIC.email,
      password: `${password}-wrong`,
    });
    const malformed = await post(authApp, '/auth/sign-in', {
      email: `${SYNTHETIC.email}@`,
      password,
    });

    for (const response of [invited, accepted, signedIn, wrong, malformed]) {
      expect(findSyntheticData(response.body)).toBeUndefined();
      expect(response.body).not.toContain(password);
    }
    expectNothingLogged();
  });

  it('returns the email in the member list on purpose, and still logs none of it', async () => {
    authLogs.lines.length = 0;
    const members = await get(authApp, '/members');
    expect(members.body).toContain(SYNTHETIC.email);
    expectNothingLogged();
  });
});

describe('admin sign-in and create tenant never log personal data', () => {
  let adminApp: FastifyInstance;
  let adminLogs: CapturedLogger;
  const clock = new TestClock();

  beforeAll(async () => {
    adminLogs = captureLogs('trace');
    adminApp = await buildAdminApp(db, clock, { logger: adminLogs.logger });
  });

  afterAll(async () => {
    await adminApp.close();
  });

  it('through admin sign-in, right and wrong, two-factor and create tenant', async () => {
    const staff = await createActiveStaff(db, ['platform_owner'], 'leak');
    adminLogs.lines.length = 0;
    const wrong = await adminPost(adminApp, '/admin/auth/sign-in', {
      email: staff.email,
      password: SYNTHETIC.passportNumber,
    });
    const unknown = await adminPost(adminApp, '/admin/auth/sign-in', {
      email: SYNTHETIC.email,
      password: SYNTHETIC.passportNumber,
    });
    const right = await adminPost(adminApp, '/admin/auth/sign-in', {
      email: staff.email,
      password: SYNTHETIC_PASSWORD,
    });
    const signedIn = await enrolFromPending(adminApp, clock, adminCookieFrom(right));
    const created = await adminPost(
      adminApp,
      '/admin/tenants',
      tenantBody('leak', {
        organisationName: `Synthetic leak ${Date.now().toString()}`,
        ownerName: SYNTHETIC.studentName,
        ownerEmail: SYNTHETIC.email,
        reason: `Pilot for ${SYNTHETIC.passportNumber}`,
      }),
      signedIn.cookie,
    );
    const invalid = await adminPost(
      adminApp,
      '/admin/tenants',
      tenantBody('leak-invalid', {
        ownerEmail: `${SYNTHETIC.email}@`,
        ownerName: SYNTHETIC.studentName,
      }),
      signedIn.cookie,
    );

    expect(created.statusCode, created.body).toBe(200);
    expect([wrong.statusCode, unknown.statusCode, invalid.statusCode]).toEqual([401, 401, 400]);
    for (const response of [wrong, unknown, right, invalid]) {
      expect(findSyntheticData(response.body)).toBeUndefined();
    }
    const logged = adminLogs.lines.join('\n');
    expect(adminLogs.lines.length).toBeGreaterThan(0);
    expect(findSyntheticData(logged)).toBeUndefined();
    expect(logged).not.toContain(staff.email);
    expect(logged).not.toContain(SYNTHETIC_PASSWORD);
  });
});
