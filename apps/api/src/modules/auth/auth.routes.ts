import {
  AcceptInviteAsCurrentUserBodySchema,
  AcceptInviteBodySchema,
  AcceptInviteResultSchema,
  JoinedOrganisationResultSchema,
  SessionSchema,
  SignedInResultSchema,
  SignInBodySchema,
  SignInNextResultSchema,
  SignInResultSchema,
  StartSupportSessionBodySchema,
  SupportSessionStartedSchema,
  SwitchOrganisationBodySchema,
  SwitchOrganisationResultSchema,
  TwoFactorCodeBodySchema,
  TwoFactorEnrolmentSchema,
  can,
} from '@aos/shared';
import type { StaffAuth } from '../../platform/auth/staff-auth';
import type { SupportSessions } from '../../platform/auth/support-session';
import { publicRoute, tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { countWaitingSupportRequests } from '../support-access';

export interface AuthDependencies {
  /** Sign-in operations. The routes never get a client that can read a session or a credential. */
  auth: StaffAuth;
  /** Starts a support session from the one-time code the admin portal showed. */
  startSupportSession: SupportSessions['start'];
}

// Per address, on top of the server-wide limit. Lockout protects an account;
// this protects the service from one address trying many accounts.
const AUTH_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
// Tighter for the support code: our staff type one code at a time, and each
// handoff also stops after five wrong codes.
const SUPPORT_CODE_RATE_LIMIT = { max: 5, timeWindow: '1 minute' };

/**
 * The sign-in, two-factor, session and invite acceptance routes.
 *
 * @param dependencies - The staff sign-in operations from platform/auth
 * @returns The routes, for routes.ts
 */
export function authRoutes(dependencies: AuthDependencies): RegisteredRoute[] {
  const { auth, startSupportSession } = dependencies;

  const signInRoute = publicRoute({
    method: 'POST',
    url: '/auth/sign-in',
    input: { body: SignInBodySchema },
    output: SignInResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      const result = await auth.signIn(body, requestId);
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
      const issued = await auth.verifyTwoFactor(sessionCookie.read(), body.code, requestId);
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
      auth.startTwoFactorEnrolment(sessionCookie.read(), requestId),
  });

  const confirmEnrolmentRoute = publicRoute({
    method: 'POST',
    url: '/auth/two-factor/enrol/confirm',
    input: { body: TwoFactorCodeBodySchema },
    output: SignedInResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      const issued = await auth.confirmTwoFactorEnrolment(
        sessionCookie.read(),
        body.code,
        requestId,
      );
      sessionCookie.write(issued.token, issued.expiresAt);
      return { next: 'app' as const };
    },
  });

  // Public: the code is the sign-in. The admin portal session that showed it
  // already required our staff member's password and two-factor.
  const supportSessionRoute = publicRoute({
    method: 'POST',
    url: '/auth/support-session',
    input: { body: StartSupportSessionBodySchema },
    output: SupportSessionStartedSchema,
    rateLimit: SUPPORT_CODE_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      // The browser's own cookie: a member signed in here is refused, never replaced.
      const started = await startSupportSession(body.code, requestId, sessionCookie.read());
      sessionCookie.write(started.token, started.accessEndsAt);
      return { next: 'app' as const, accessEndsAt: started.accessEndsAt.toISOString() };
    },
  });

  const signOutRoute = publicRoute({
    method: 'POST',
    url: '/auth/sign-out',
    output: SignInNextResultSchema,
    handler: async ({ sessionCookie, requestId }) => {
      await auth.signOut(sessionCookie.read(), requestId);
      sessionCookie.clear();
      return { next: 'sign_in' as const };
    },
  });

  const acceptInviteRoute = publicRoute({
    method: 'POST',
    url: '/auth/accept-invite',
    input: { body: AcceptInviteBodySchema },
    output: AcceptInviteResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: async ({ body, sessionCookie, requestId }) => {
      const { session, next } = await auth.acceptInvite(body, requestId);
      if (session) sessionCookie.write(session.token, session.expiresAt);
      return { next };
    },
  });

  // Public because the invite belongs to another organisation than the
  // session's active one; the service requires a session that finished
  // two-factor and audits the join in the inviting organisation.
  const acceptInviteAsCurrentUserRoute = publicRoute({
    method: 'POST',
    url: '/auth/accept-invite/current-user',
    input: { body: AcceptInviteAsCurrentUserBodySchema },
    output: JoinedOrganisationResultSchema,
    rateLimit: AUTH_RATE_LIMIT,
    handler: ({ body, sessionCookie, requestId }) =>
      auth.acceptInviteAsCurrentUser(sessionCookie.read(), body.token, requestId),
  });

  const sessionRoute = tenantRoute({
    method: 'GET',
    url: '/auth/session',
    action: 'session.read',
    output: SessionSchema,
    handler: async ({ actor, db, requestId }) => {
      const session = await auth.describeSession(actor, requestId);
      // Only the person who decides support requests gets the count, so the
      // session read of every other role costs no extra query. A support
      // session reads as the owner but never decides, so it is left out.
      if (actor.kind !== 'member' || !can(actor.role, 'support_access.decide')) return session;
      return { ...session, waitingSupportRequests: await countWaitingSupportRequests(db) };
    },
  });

  const switchOrganisationRoute = tenantRoute({
    method: 'POST',
    url: '/auth/switch-organisation',
    action: 'session.switch',
    // Open while suspended: lets the person move to another organisation they belong to.
    allowedWhileSuspended: true,
    input: { body: SwitchOrganisationBodySchema },
    output: SwitchOrganisationResultSchema,
    audit: {
      action: 'auth.switch_organisation',
      resource: (result) => ({ type: 'organisation', id: result.organisation.id }),
    },
    handler: ({ actor, body, sessionCookie, requestId }) =>
      auth.switchOrganisation(actor, sessionCookie.read(), body.organisationId, requestId),
  });

  return [
    signInRoute,
    twoFactorRoute,
    startEnrolmentRoute,
    confirmEnrolmentRoute,
    supportSessionRoute,
    signOutRoute,
    acceptInviteRoute,
    acceptInviteAsCurrentUserRoute,
    sessionRoute,
    switchOrganisationRoute,
  ];
}
