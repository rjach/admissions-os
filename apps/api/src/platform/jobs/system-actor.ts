import { SYSTEM_ACTOR_ID } from '../audit/audit';
import type { Actor } from '../context';

/**
 * The actor a background job runs as: Admissions OS itself, in one
 * organisation. The tenant client reads the organisation from it, so a job
 * reaches that organisation's data and nothing else.
 *
 * The context type needs a role. The least-privileged staff role is used, and
 * nothing in a job reads it: a job does work a person already asked for and
 * was allowed to ask for, checked by the route that queued it.
 *
 * @param orgId - The organisation of the job
 */
export function systemActor(orgId: string): Actor {
  return { userId: SYSTEM_ACTOR_ID, orgId, role: 'front_desk', branchIds: [] };
}
