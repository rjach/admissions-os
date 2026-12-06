import {
  SessionSchema,
  SignedInResultSchema,
  SignInNextResultSchema,
  SignInResultSchema,
  SwitchOrganisationResultSchema,
  TwoFactorEnrolmentSchema,
  type Session,
  type SignInResult,
  type TwoFactorEnrolment,
} from '@aos/shared';
import * as z from 'zod/mini';
import { ApiError, apiRequest } from './api-client';

/*
  Every call to the sign-in API, in one place, so a change to the contract is
  a change to this file. POSTs that take no input send {} because the API
  refuses an empty JSON body.
*/

const NO_INPUT = {};

/**
 * Today the API answers an accepted invite with "sign in". The fixed API will
 * answer a new user with a session that still needs two-factor setup, so both
 * answers are accepted here.
 */
const AcceptInviteResultSchema = z.object({ next: z.enum(['sign_in', 'enrol_two_factor']) });
const AcceptInviteAsCurrentUserResultSchema = z.object({});

/**
 * Reads who is signed in. "Not signed in" is an answer, not a failure, so it
 * comes back as null and only real failures (network, server) are errors.
 *
 * @param signal - Cancels the request when the screen is left
 * @returns The session, or null when nobody is fully signed in
 * @throws ApiError for any failure other than unauthenticated
 */
export async function fetchSession(signal?: AbortSignal): Promise<Session | null> {
  try {
    return await apiRequest('/auth/session', SessionSchema, signal ? { signal } : {});
  } catch (error) {
    if (error instanceof ApiError && error.code === 'unauthenticated') return null;
    throw error;
  }
}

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

/** Ends the session on the server. The caller clears the query cache. */
export async function signOut(): Promise<void> {
  await apiRequest('/auth/sign-out', SignInNextResultSchema, { method: 'POST', body: NO_INPUT });
}

/** Makes another of the person's organisations the active one. */
export async function switchOrganisation(organisationId: string): Promise<void> {
  await apiRequest('/auth/switch-organisation', SwitchOrganisationResultSchema, {
    method: 'POST',
    body: { organisationId },
  });
}

/** Accepts an invite as a person new to Admissions OS, setting their name and password. */
export function acceptInviteAsNewUser(body: { token: string; name: string; password: string }) {
  return apiRequest('/auth/accept-invite', AcceptInviteResultSchema, { method: 'POST', body });
}

/**
 * Accepts an invite as the person already signed in.
 * The route is being added to the API; its path may still change.
 */
export async function acceptInviteAsCurrentUser(token: string): Promise<void> {
  await apiRequest('/auth/accept-invite/current-user', AcceptInviteAsCurrentUserResultSchema, {
    method: 'POST',
    body: { token },
  });
}
