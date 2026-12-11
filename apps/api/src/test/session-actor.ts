import type { OrganisationStatus } from '@aos/shared';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../platform/audit/audit';
import type { StaffSessionActor, SupportSessionActor } from '../platform/auth/session';
import type { Actor } from '../platform/context';

/**
 * The staff session a fixed test actor resolves to: the actor, in an
 * organisation with the given status (active unless a test says otherwise).
 * A session actor (a support actor from supportSessionActor) is used as it is.
 *
 * @param actor - The acting member of staff, a session actor, or null for nobody
 * @param organisationStatus - The status of the actor's organisation
 */
export function sessionOf(
  actor: Actor | StaffSessionActor | null,
  organisationStatus: OrganisationStatus = 'active',
): StaffSessionActor | null {
  if (!actor) return null;
  if ('organisationStatus' in actor) return actor;
  return { ...actor, kind: 'member', organisationStatus };
}

/**
 * Admissions OS support in a support session for one organisation.
 *
 * @param orgId - The organisation
 * @param supportAccessRequestId - The approved request
 * @param accessEndsAt - When access ends
 */
export function supportSessionActor(
  orgId: string,
  supportAccessRequestId: string,
  accessEndsAt: Date,
): SupportSessionActor {
  return {
    kind: 'support',
    userId: PLATFORM_SUPPORT_ACTOR_ID,
    orgId,
    role: 'owner',
    branchIds: [],
    organisationStatus: 'active',
    supportAccessRequestId,
    accessEndsAt,
  };
}
