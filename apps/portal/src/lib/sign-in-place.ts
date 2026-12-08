/*
  Where a signed-out student signs in again. The portal's sign-in page is per
  organisation (`/sign-in/<orgId>`), and a portal session does not tell the
  page its organisation. The ID is learnt from the invite token or the sign-in
  link and kept in memory only: no browser storage, and a reload forgets it.
  An organisation ID is not personal data; it names the consultancy.
*/

let knownOrganisationId: string | null = null;

/** Remembers the organisation this tab signed in to. */
export function rememberOrganisation(organisationId: string): void {
  knownOrganisationId = organisationId;
}

export function rememberedOrganisation(): string | null {
  return knownOrganisationId;
}

/** For tests: module memory is shared between them. */
export function forgetOrganisation(): void {
  knownOrganisationId = null;
}
