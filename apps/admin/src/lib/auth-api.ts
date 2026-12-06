import {
  AdminSignInResultSchema,
  SignedInResultSchema,
  SignInNextResultSchema,
  TwoFactorEnrolmentSchema,
} from '@aos/shared';
import * as z from 'zod/mini';
import { apiRequest } from './api-client';

const AcceptInviteResultSchema = z.object({ next: z.literal('enrol_two_factor') });

/** The admin sign-in steps. Each sets or clears the HttpOnly admin cookie; nothing is stored here. */
export const adminAuth = {
  signIn: (body: { email: string; password: string }) =>
    apiRequest('/admin/auth/sign-in', AdminSignInResultSchema, { method: 'POST', body }),
  verifyCode: (code: string) =>
    apiRequest('/admin/auth/two-factor', SignedInResultSchema, {
      method: 'POST',
      body: { code },
    }),
  startEnrolment: () =>
    apiRequest('/admin/auth/two-factor/enrol', TwoFactorEnrolmentSchema, { method: 'POST' }),
  confirmEnrolment: (code: string) =>
    apiRequest('/admin/auth/two-factor/enrol/confirm', SignedInResultSchema, {
      method: 'POST',
      body: { code },
    }),
  acceptInvite: (body: { token: string; name: string; password: string }) =>
    apiRequest('/admin/auth/accept-invite', AcceptInviteResultSchema, { method: 'POST', body }),
  signOut: () => apiRequest('/admin/auth/sign-out', SignInNextResultSchema, { method: 'POST' }),
};
