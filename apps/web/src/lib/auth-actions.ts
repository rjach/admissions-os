import {
  AcceptInviteResultSchema,
  JoinedOrganisationResultSchema,
  SignedInResultSchema,
  SignInResultSchema,
  TwoFactorEnrolmentSchema,
  type AcceptInviteBody,
  type AcceptInviteResult,
  type SignInResult,
  type TwoFactorEnrolment,
} from '@aos/shared';
import { apiRequest } from './api-client';

/*
  The sign-in, two-factor and invite steps. Apart from auth-api.ts, which the
  signed-in frame needs at once, so these load only with their own screens.
  POSTs that take no input send {} because the API refuses an empty JSON body.
*/

const NO_INPUT = {};

/** Checks the password. @returns which two-factor step comes next */
export function signInWithPassword(body: {
  email: string;
  password: string;
}): Promise<SignInResult> {
  return apiRequest('/auth/sign-in', SignInResultSchema, { method: 'POST', body });
}

/** Finishes sign-in with an authenticator code. */
export async function verifyTwoFactorCode(code: string): Promise<void> {
  await apiRequest('/auth/two-factor', SignedInResultSchema, { method: 'POST', body: { code } });
}

/** Creates a new authenticator secret. It is shown once and never again. */
export function startTwoFactorEnrolment(): Promise<TwoFactorEnrolment> {
  return apiRequest('/auth/two-factor/enrol', TwoFactorEnrolmentSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Proves the authenticator app is set up, which finishes sign-in. */
export async function confirmTwoFactorEnrolment(code: string): Promise<void> {
  await apiRequest('/auth/two-factor/enrol/confirm', SignedInResultSchema, {
    method: 'POST',
    body: { code },
  });
}

/**
 * Accepts an invite as a person new to Admissions OS, setting their name and password.
 *
 * @returns `enrol_two_factor` for a new person, whose session now needs two-factor setup;
 *   `sign_in_to_accept` when the email already has an account, which must sign in to accept
 */
export function acceptInviteAsNewUser(body: AcceptInviteBody): Promise<AcceptInviteResult> {
  return apiRequest('/auth/accept-invite', AcceptInviteResultSchema, { method: 'POST', body });
}

/** Accepts an invite as the person already signed in with two-factor. */
export async function acceptInviteAsCurrentUser(token: string): Promise<void> {
  await apiRequest('/auth/accept-invite/current-user', JoinedOrganisationResultSchema, {
    method: 'POST',
    body: { token },
  });
}
