import {
  SessionSchema,
  SignInNextResultSchema,
  SwitchOrganisationResultSchema,
  type Session,
} from '@aos/shared';
import { ApiError, apiRequest } from './api-client';

/*
  The session calls the signed-in frame needs at once: who is signed in,
  sign out and switch organisation. The sign-in, two-factor and invite steps
  are in auth-actions.ts, loaded only with their screens. POSTs that take no input send {} because the API
  refuses an empty JSON body.
*/

const NO_INPUT = {};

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
