import {
  AcceptInviteBodySchema,
  SessionSchema,
  SignedInResultSchema,
  SignInBodySchema,
  SignInNextResultSchema,
  SignInResultSchema,
  SwitchOrganisationBodySchema,
  SwitchOrganisationResultSchema,
  TwoFactorCodeBodySchema,
  TwoFactorEnrolmentSchema,
} from '@aos/shared';
import type { BreachCheck } from '../../platform/auth/breach-check';
import type { Clock } from '../../platform/auth/session';
import type { Database } from '../../platform/db/database';
import { publicRoute, tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import {
  acceptInvite,
  confirmTwoFactorEnrolment,
  describeSession,
  signIn,
  signOut,
  startTwoFactorEnrolment,
  switchOrganisation,
  verifyTwoFactor,
} from './auth.service';

export interface AuthDependencies {
  /** Session and switch routes read memberships in organisations other than the active one. */
  db: Database;
  clock: Clock;
  encryptionKey: Buffer;
  checkPasswordBreached: BreachCheck;
}

// Per address, on top of the server-wide limit. Lockout protects an account;
// this protects the service from one address trying many accounts.
const AUTH_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };

/**
 * The sign-in, two-factor, session and invite acceptance routes.
 *
 * @param dependencies - Database, clock, TOTP encryption key and breach check
 * @returns The routes, for routes.ts
 */
export function authRoutes(dependencies: AuthDependencies): RegisteredRoute[] {
  const { db, clock, encryptionKey, checkPasswordBreached } = dependencies;

  const signInRoute = publicRoute({
    method: 'POST',
    url: '/auth/sign-in',
    input: { body: SignInBodySchema },
    output: SignInResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      const result = await signIn(db, body, { now: clock(), requestId });
      sessionCookie.write(result.token, result.expiresAt);
      return { next: result.next };
    },
  });

  const twoFactorRoute = publicRoute({
    method: 'POST',
    url: '/auth/two-factor',
    input: { body: TwoFactorCodeBodySchema },
    output: SignedInResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      const issued = await verifyTwoFactor(db, sessionCookie.read(), body.code, {
        now: clock(),
        requestId,
        encryptionKey,
      });
      sessionCookie.write(issued.token, issued.expiresAt);
      return { next: 'app' as const };
    },
  });

  const startEnrolmentRoute = publicRoute({
    method: 'POST',
    url: '/auth/two-factor/enrol',
    output: TwoFactorEnrolmentSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: ({ sessionCookie, requestId }) =>
      startTwoFactorEnrolment(db, sessionCookie.read(), { now: clock(), requestId, encryptionKey }),
  });

  const confirmEnrolmentRoute = publicRoute({
    method: 'POST',
    url: '/auth/two-factor/enrol/confirm',
    input: { body: TwoFactorCodeBodySchema },
    output: SignedInResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      const issued = await confirmTwoFactorEnrolment(db, sessionCookie.read(), body.code, {
        now: clock(),
        requestId,
        encryptionKey,
      });
      sessionCookie.write(issued.token, issued.expiresAt);
      return { next: 'app' as const };
    },
  });

  const signOutRoute = publicRoute({
    method: 'POST',
    url: '/auth/sign-out',
    output: SignInNextResultSchema,
    handler: async ({ sessionCookie, requestId }) => {
      await signOut(db, sessionCookie.read(), { now: clock(), requestId });
      sessionCookie.clear();
      return { next: 'sign_in' as const };
    },
  });

  const acceptInviteRoute = publicRoute({
    method: 'POST',
    url: '/auth/accept-invite',
    input: { body: AcceptInviteBodySchema },
    output: SignInNextResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, requestId }) => {
      await acceptInvite(db, body, { now: clock(), requestId, checkPasswordBreached });
      return { next: 'sign_in' as const };
    },
  });

  const sessionRoute = tenantRoute({
    method: 'GET',
    url: '/auth/session',
    action: 'session.read',
    output: SessionSchema,
    handler: ({ actor, requestId }) => describeSession(db, actor, requestId),
  });

  const switchOrganisationRoute = tenantRoute({
    method: 'POST',
    url: '/auth/switch-organisation',
    action: 'session.switch',
    input: { body: SwitchOrganisationBodySchema },
    output: SwitchOrganisationResultSchema,
    audit: {
      action: 'auth.switch_organisation',
      resource: (result) => ({ type: 'organisation', id: result.organisation.id }),
    },
    handler: ({ actor, body, sessionCookie, requestId }) =>
      switchOrganisation(db, actor, sessionCookie.read(), body.organisationId, {
        now: clock(),
        requestId,
      }),
  });

  return [
    signInRoute,
    twoFactorRoute,
    startEnrolmentRoute,
    confirmEnrolmentRoute,
    signOutRoute,
    acceptInviteRoute,
    sessionRoute,
    switchOrganisationRoute,
  ];
}
