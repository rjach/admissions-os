import {
  AcceptStaffInviteBodySchema,
  AdminSessionSchema,
  AdminSignInResultSchema,
  SignedInResultSchema,
  SignInBodySchema,
  SignInNextResultSchema,
  TwoFactorCodeBodySchema,
  TwoFactorEnrolmentSchema,
} from '@aos/shared';
import * as z from 'zod/mini';
import type { AdminAccounts } from '../../platform/admin-auth/admin-accounts';
import { adminPublicRoute, adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import { describeAdminSession } from './admin-auth.service';

export interface AdminAuthDependencies {
  adminAccounts: AdminAccounts;
}

// Per address, on top of the server-wide limit and the per-account lockout.
const ADMIN_AUTH_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };

const AcceptStaffInviteResultSchema = z.object({ next: z.literal('enrol_two_factor') });

/**
 * Admin sign-in, two-factor, invite acceptance, sign-out and session.
 *
 * @param dependencies - The admin account service
 * @returns The routes, for routes.ts
 */
export function adminAuthRoutes({ adminAccounts }: AdminAuthDependencies): RegisteredRoute[] {
  const signInRoute = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/sign-in',
    input: { body: SignInBodySchema },
    output: AdminSignInResultSchema,
    rateLimit: ADMIN_AUTH_RATE_LIMIT,
    handler: async ({ body, adminCookie, requestId }) => {
      const result = await adminAccounts.signIn(body, requestId);
      adminCookie.write(result.token, result.expiresAt);
      return { next: result.next };
    },
  });

  const twoFactorRoute = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/two-factor',
    input: { body: TwoFactorCodeBodySchema },
    output: SignedInResultSchema,
    rateLimit: ADMIN_AUTH_RATE_LIMIT,
    handler: async ({ body, adminCookie, requestId, clientAddress, userAgent }) => {
      const issued = await adminAccounts.verifyTwoFactor(adminCookie.read(), body.code, requestId, {
        clientAddress,
        userAgent,
      });
      adminCookie.write(issued.token, issued.expiresAt);
      return { next: 'app' as const };
    },
  });

  const startEnrolmentRoute = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/two-factor/enrol',
    output: TwoFactorEnrolmentSchema,
    rateLimit: ADMIN_AUTH_RATE_LIMIT,
    handler: ({ adminCookie }) => adminAccounts.startEnrolment(adminCookie.read()),
  });

  const confirmEnrolmentRoute = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/two-factor/enrol/confirm',
    input: { body: TwoFactorCodeBodySchema },
    output: SignedInResultSchema,
    rateLimit: ADMIN_AUTH_RATE_LIMIT,
    handler: async ({ body, adminCookie, requestId, clientAddress, userAgent }) => {
      const issued = await adminAccounts.confirmEnrolment(
        adminCookie.read(),
        body.code,
        requestId,
        {
          clientAddress,
          userAgent,
        },
      );
      adminCookie.write(issued.token, issued.expiresAt);
      return { next: 'app' as const };
    },
  });

  const acceptInviteRoute = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/accept-invite',
    input: { body: AcceptStaffInviteBodySchema },
    output: AcceptStaffInviteResultSchema,
    rateLimit: ADMIN_AUTH_RATE_LIMIT,
    handler: async ({ body, adminCookie, requestId }) => {
      const result = await adminAccounts.acceptInvite(body, requestId);
      adminCookie.write(result.token, result.expiresAt);
      return { next: result.next };
    },
  });

  const signOutRoute = adminPublicRoute({
    method: 'POST',
    url: '/admin/auth/sign-out',
    output: SignInNextResultSchema,
    handler: async ({ adminCookie, requestId }) => {
      await adminAccounts.signOut(adminCookie.read(), requestId);
      adminCookie.clear();
      return { next: 'sign_in' as const };
    },
  });

  const sessionRoute = adminRoute({
    method: 'GET',
    url: '/admin/auth/session',
    action: 'admin_session.read',
    output: AdminSessionSchema,
    handler: ({ db, actor }) => describeAdminSession(db, actor),
  });

  return [
    signInRoute,
    twoFactorRoute,
    startEnrolmentRoute,
    confirmEnrolmentRoute,
    acceptInviteRoute,
    signOutRoute,
    sessionRoute,
  ];
}
