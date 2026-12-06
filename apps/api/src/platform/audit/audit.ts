import type { Actor } from '../context';
import type { TenantTransaction } from '../db/database';

export interface AuditedChange {
  /** What happened, as `resource.verb`, for example `branch.create`. */
  action: string;
  resourceType: string;
  resourceId: string;
}

/**
 * Writes the audit event for a change. It takes the transaction of the change
 * itself, so the two commit or fail together: there is never a change without
 * its record, or a record of a change that did not happen.
 *
 * The actor needs only a user and an organisation, so sign-in steps, which
 * run before a role is known, can record what they did.
 *
 * Only IDs are stored. Never put names, document numbers or other personal
 * data in an audit event.
 */
export async function recordAudit(
  transaction: TenantTransaction,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  requestId: string,
  change: AuditedChange,
): Promise<void> {
  await transaction.auditEvent.create({
    data: {
      orgId: actor.orgId,
      actorUserId: actor.userId,
      action: change.action,
      resourceType: change.resourceType,
      resourceId: change.resourceId,
      requestId,
    },
  });
}
