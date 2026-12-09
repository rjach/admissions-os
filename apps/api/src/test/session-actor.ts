import type { OrganisationStatus } from '@aos/shared';
import type { StaffSessionActor } from '../platform/auth/session';
import type { Actor } from '../platform/context';

/**
 * The staff session a fixed test actor resolves to: the actor, in an
 * organisation with the given status (active unless a test says otherwise).
 *
 * @param actor - The acting member of staff, or null for nobody
 * @param organisationStatus - The status of the actor's organisation
 */
export function sessionOf(
  actor: Actor | null,
  organisationStatus: OrganisationStatus = 'active',
): StaffSessionActor | null {
  return actor ? { ...actor, kind: 'member', organisationStatus } : null;
}
