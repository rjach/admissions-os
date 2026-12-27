import { randomBytes } from 'node:crypto';
import type { PlatformRole } from '@aos/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Logger } from 'pino';
import { seedDraftPlans } from '../../scripts/plan-seeds';
import { createAdminAccounts } from '../platform/admin-auth/admin-accounts';
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionResolver,
} from '../platform/admin-auth/admin-session';
import { hashPassword } from '../platform/auth/password';
import { createSessionResolver } from '../platform/auth/session';
import { totpAt } from '../platform/auth/totp';
import type { Database } from '../platform/db/database';
import type { AdminAuthTransaction } from '../platform/db/admin-client';
import { buildApp } from '../platform/http/app';
import { createLogger } from '../platform/logger';
import { createRoutes, type BillingSetup } from '../routes';
import {
  documentTestDependencies,
  base32Decode,
  SYNTHETIC_PASSWORD,
  uniqueSuffix,
  WEB_ORIGIN,
  type TestClock,
} from './auth-harness';

export const ADMIN_ORIGIN = 'http://localhost:5174';
export const FROM_ADMIN = { origin: ADMIN_ORIGIN };

/** The real app with both portals, the real resolvers and a real database. */
export async function buildAdminApp(
  db: Database,
  clock: TestClock,
  options: {
    logger?: Logger;
    billing?: BillingSetup;
    onSuccessfulSignIn?: (
      transaction: AdminAuthTransaction,
      staffId: string,
      at: Date,
      requestId: string,
      context: { clientAddress: string; userAgent: string },
    ) => Promise<void>;
  } = {},
): Promise<FastifyInstance> {
  const encryptionKey = randomBytes(32);
  const checkPasswordBreached = () => Promise.resolve(false);
  const adminAccounts = createAdminAccounts({
    adminAuth: db.adminAuth,
    clock: clock.now,
    encryptionKey,
    checkPasswordBreached,
    adminOrigin: ADMIN_ORIGIN,
    ...(options.onSuccessfulSignIn ? { onSuccessfulSignIn: options.onSuccessfulSignIn } : {}),
  });
  await seedDraftPlans(db);
  const logger = options.logger ?? createLogger({ level: 'silent', pretty: false });
  return buildApp({
    env: { WEB_ORIGIN, ADMIN_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger,
    db,
    resolveSession: createSessionResolver(db, clock.now, false),
    resolveAdminSession: createAdminSessionResolver(db.adminAuth, clock.now, false),
    routes: createRoutes({
      db,
      ...(await documentTestDependencies(logger)),
      clock: clock.now,
      encryptionKey,
      checkPasswordBreached,
      webOrigin: WEB_ORIGIN,
      adminAccounts,
      ...(options.billing ? { billing: options.billing } : {}),
    }),
  });
}

export const adminEmailFor = (label: string) =>
  `admin-${label}-${uniqueSuffix()}@synthetic.invalid`;

/** An active staff member with a password and no two-factor yet, written directly. */
export async function createActiveStaff(
  db: Database,
  roles: PlatformRole[],
  label = 'staff',
): Promise<{ id: string; email: string }> {
  const email = adminEmailFor(label);
  const staff = await db.adminAuth.platformStaff.create({
    data: {
      email,
      name: 'Synthetic Admin',
      passwordHash: await hashPassword(SYNTHETIC_PASSWORD),
      roles,
      status: 'active',
    },
    select: { id: true },
  });
  return { id: staff.id, email };
}

export function adminCookieFrom(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((candidate) => candidate.name === ADMIN_COOKIE_NAME);
  if (!cookie?.value) {
    throw new Error(
      `No admin cookie in a ${String(response.statusCode)} response: ${response.body}`,
    );
  }
  return `${ADMIN_COOKIE_NAME}=${cookie.value}`;
}

export function adminPost(
  app: FastifyInstance,
  url: string,
  payload: Record<string, unknown> | undefined,
  cookie?: string,
) {
  return app.inject({
    method: 'POST',
    url: `/api${url}`,
    headers: cookie ? { ...FROM_ADMIN, cookie } : FROM_ADMIN,
    // A different address per request, so the per-address sign-in rate limit does not
    // stand in for the per-account lockout these tests are about.
    remoteAddress: syntheticAddress(),
    ...(payload ? { payload } : {}),
  });
}

function syntheticAddress(): string {
  const [a = 0, b = 0, c = 0] = randomBytes(3);
  return `10.${String(a)}.${String(b)}.${String(c)}`;
}

export interface AdminSignedIn {
  cookie: string;
  totpSecret: Buffer;
}

/** Signs in with the password, enrols an authenticator and confirms it. */
export async function adminSignInAndEnrol(
  app: FastifyInstance,
  clock: TestClock,
  email: string,
  password = SYNTHETIC_PASSWORD,
): Promise<AdminSignedIn> {
  const signedIn = await adminPost(app, '/admin/auth/sign-in', { email, password });
  if (signedIn.statusCode !== 200) throw new Error(`admin sign-in: ${signedIn.body}`);
  return enrolFromPending(app, clock, adminCookieFrom(signedIn));
}

/** Completes two-factor enrolment from a pending admin session. */
export async function enrolFromPending(
  app: FastifyInstance,
  clock: TestClock,
  pending: string,
): Promise<AdminSignedIn> {
  const enrolment = await adminPost(app, '/admin/auth/two-factor/enrol', undefined, pending);
  if (enrolment.statusCode !== 200) throw new Error(`admin enrol: ${enrolment.body}`);
  const totpSecret = base32Decode(enrolment.json<{ secret: string }>().secret);
  const confirmed = await adminPost(
    app,
    '/admin/auth/two-factor/enrol/confirm',
    { code: totpAt(totpSecret, clock.now()) },
    pending,
  );
  if (confirmed.statusCode !== 200) throw new Error(`admin confirm: ${confirmed.body}`);
  return { cookie: adminCookieFrom(confirmed), totpSecret };
}

/** A new active admin with the given roles, signed in with two-factor. */
export async function signedInAdmin(
  app: FastifyInstance,
  db: Database,
  clock: TestClock,
  roles: PlatformRole[],
): Promise<AdminSignedIn & { staffId: string; email: string }> {
  const staff = await createActiveStaff(db, roles);
  const signedIn = await adminSignInAndEnrol(app, clock, staff.email);
  return { ...signedIn, staffId: staff.id, email: staff.email };
}

export function tenantBody(label: string, overrides: Record<string, unknown> = {}) {
  return {
    organisationName: `Synthetic ${label}`,
    countryCode: 'NP',
    branchName: 'Main branch',
    planCode: 'np-office-monthly',
    status: 'pilot',
    pilotEndsOn: '2099-01-31',
    ownerName: 'Synthetic Owner',
    ownerEmail: `owner-${label}-${uniqueSuffix()}@synthetic.invalid`,
    reason: 'Signed pilot agreement',
    ...overrides,
  };
}
