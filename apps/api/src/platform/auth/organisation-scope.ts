import type { Role } from '@aos/shared';
import { runWithContext, type Actor } from '../context';
import type { Database } from '../db/database';

// Sign-in has to read a membership before it knows the person's role. The
// tenant client needs an actor to scope by, so these lookups run as the role
// with the fewest permissions. Nothing reads the role from this context: the
// route pipeline decides permissions from the actor the resolver returns.
const LOOKUP_ROLE: Role = 'front_desk';

/**
 * Runs tenant work inside one organisation for a sign-in step, before the
 * person's role is known. Every tenant query inside is limited to `orgId`.
 *
 * @param orgId - The organisation to scope to
 * @param userId - The person the work is for
 * @param requestId - For logs
 * @param work - Asynchronous work, awaited inside the context (L-001)
 */
export function runInOrganisation<TResult>(
  orgId: string,
  userId: string,
  requestId: string,
  work: () => Promise<TResult>,
): Promise<TResult> {
  const actor: Actor = { userId, orgId, role: LOOKUP_ROLE, branchIds: [] };
  return runWithContext({ requestId, actor }, work);
}

export interface ActiveMembership {
  orgId: string;
  displayName: string;
  role: Role;
  branchIds: string[];
  createdAt: Date;
}

/**
 * The person's active membership in one organisation, read through the tenant client.
 *
 * @returns The membership, or null when there is none or it is not active
 */
export function findActiveMembership(
  db: Database,
  orgId: string,
  userId: string,
  requestId: string,
): Promise<ActiveMembership | null> {
  return runInOrganisation(orgId, userId, requestId, () =>
    db.tenant.membership.findFirst({
      where: { userId, status: 'active' },
      select: { orgId: true, displayName: true, role: true, branchIds: true, createdAt: true },
    }),
  );
}

/**
 * The person's active memberships across the organisations listed on their
 * user record. Each one is read inside its own organisation's scope, so no
 * query ever spans two tenants. A person belongs to a handful at most.
 *
 * @param orgIds - From `User.membershipOrgIds`
 * @returns Active memberships, most recently created first
 */
export async function findActiveMemberships(
  db: Database,
  userId: string,
  orgIds: readonly string[],
  requestId: string,
): Promise<ActiveMembership[]> {
  const found: ActiveMembership[] = [];
  for (const orgId of orgIds) {
    // One query per organisation, in sequence: each must run in its own tenant context.
    const membership = await findActiveMembership(db, orgId, userId, requestId);
    if (membership) found.push(membership);
  }
  return found.sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime());
}
