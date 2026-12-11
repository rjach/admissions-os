/*
  Where a signed-out student signs in again. The portal's sign-in page is per
  organisation (`/sign-in/<orgId>`), and a portal session does not tell the
  page its organisation. The ID is learnt from the invite token, the sign-in
  link, or the `signInUrl` the API sends with every session check, and kept in
  memory only: no browser storage. A reload forgets it until the next check.
  An organisation ID is not personal data; it names the consultancy.
*/

import { isOrganisationId } from './invite-fragment';

const SIGN_IN_PATH = /^\/sign-in\/([^/]+)$/;

let knownOrganisationId: string | null = null;

/** Remembers the organisation this tab signed in to. */
export function rememberOrganisation(organisationId: string): void {
  knownOrganisationId = organisationId;
}

export function rememberedOrganisation(): string | null {
  return knownOrganisationId;
}

/**
 * The organisation of a sign-in link the API sent: `<portal>/sign-in/<orgId>`,
 * or only the path when the API has no portal origin configured.
 *
 * @returns The organisation ID, or null when the link is not shaped as expected
 */
export function organisationOfSignInUrl(signInUrl: string): string | null {
  let path: string;
  try {
    path = new URL(signInUrl, window.location.origin).pathname;
  } catch {
    return null;
  }
  const organisationId = SIGN_IN_PATH.exec(path)?.[1] ?? '';
  return isOrganisationId(organisationId) ? organisationId : null;
}

/** For tests: module memory is shared between them. */
export function forgetOrganisation(): void {
  knownOrganisationId = null;
}
