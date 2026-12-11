/*
  The invite link is `<portal>/invite#token=<orgId>.<accountId>.<secret>`
  (apps/api/src/modules/portal/portal-accounts.service.ts). The token sits in
  the fragment, which browsers never send to a server, so it reaches no log.
  The page reads it once and then removes it from the address and history.
*/

const TOKEN_PARAMETER = 'token';
const TOKEN_SEPARATOR = '.';
const OBJECT_ID = /^[0-9a-f]{24}$/;

/**
 * @param hash - The location's fragment, with or without the leading `#`
 * @returns The invite token, or null when the fragment has none
 */
export function inviteTokenFromFragment(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get(TOKEN_PARAMETER);
  return token && token.length > 0 ? token : null;
}

/**
 * The organisation an invite belongs to: the token's first part. Used only to
 * offer that organisation's sign-in page later; it grants nothing.
 *
 * @returns The organisation ID, or null when the token is not shaped as expected
 */
export function organisationOfInvite(token: string): string | null {
  const organisationId = token.split(TOKEN_SEPARATOR)[0] ?? '';
  return isOrganisationId(organisationId) ? organisationId : null;
}

/** An organisation ID as the API writes it: 24 lower-case hex characters. */
export function isOrganisationId(value: string): boolean {
  return OBJECT_ID.test(value);
}
