import { runWithContext, type Actor, type StudentActor } from '../context';
import type { Database, TenantTransaction } from '../db/database';

/**
 * Who an audit event names. A member by default; a background job of the
 * system when `kind` is `system`, with the person whose action queued it; the
 * student in the portal when `kind` is `student`, with `userId` the portal
 * account; Admissions OS support in a support session when `kind` is `support`.
 */
export type AuditActor = Pick<Actor, 'userId' | 'orgId'> & {
  kind?: 'member' | 'support' | 'system' | 'student';
  /** For a system actor: the user whose action queued the work, or null. */
  onBehalfOfUserId?: string | null;
};

/**
 * Stands in for "a person at Admissions OS" in a tenant's audit log, from the admin
 * portal or in a support session. Not a user:
 * the tenant sees "changed by Admissions OS support", never which of our staff.
 * The named person is in the admin audit log.
 */
export const PLATFORM_SUPPORT_ACTOR_ID = '000000000000000000000000';

/**
 * Stands in for "Admissions OS itself" in a tenant's audit log: a background
 * job such as the upload check. Not a user, and distinct from support.
 */
export const SYSTEM_ACTOR_ID = '000000000000000000000001';

/**
 * The audit actor for a background job in one organisation.
 *
 * @param orgId - The organisation the job belongs to
 * @param onBehalfOfUserId - The user whose action queued the job, or null
 */
export function systemAuditActor(orgId: string, onBehalfOfUserId: string | null): AuditActor {
  return { userId: SYSTEM_ACTOR_ID, orgId, kind: 'system', onBehalfOfUserId };
}

/**
 * The audit actor for the student in the portal. The event names the portal
 * account, never a member, so it cannot be mistaken for a colleague's change.
 */
export function studentAuditActor(student: StudentActor): AuditActor {
  return { userId: student.portalAccountId, orgId: student.orgId, kind: 'student' };
}

/** The fields that name the actor on an audit event row. */
function actorFields(actor: AuditActor) {
  // A support session never names a person to the organisation, whatever the actor carries.
  if (actor.kind === 'support') {
    return {
      orgId: actor.orgId,
      actorUserId: PLATFORM_SUPPORT_ACTOR_ID,
      actorKind: 'platform_support' as const,
    };
  }
  const base = { orgId: actor.orgId, actorUserId: actor.userId };
  if (actor.kind === 'student') return { ...base, actorKind: 'student' as const };
  if (actor.kind !== 'system') return base;
  return {
    ...base,
    actorKind: 'system' as const,
    ...(actor.onBehalfOfUserId ? { onBehalfOfUserId: actor.onBehalfOfUserId } : {}),
  };
}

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
  actor: AuditActor,
  requestId: string,
  change: AuditedChange,
): Promise<void> {
  await transaction.auditEvent.create({
    data: {
      ...actorFields(actor),
      action: change.action,
      resourceType: change.resourceType,
      resourceId: change.resourceId,
      requestId,
    },
  });
}

/**
 * Writes several audit events for one change in a single write, inside the
 * change's transaction: for example one per student when a departing member's
 * students are reassigned in bulk. IDs only, as for recordAudit.
 *
 * @param transaction - The tenant client in the change's transaction
 * @param actor - Who made the change
 * @param requestId - The request
 * @param changes - One entry per record changed. Nothing is written for an empty list
 */
export async function recordAuditEvents(
  transaction: TenantTransaction,
  actor: AuditActor,
  requestId: string,
  changes: readonly AuditedChange[],
): Promise<void> {
  if (changes.length === 0) return;
  await transaction.auditEvent.createMany({
    data: changes.map((change) => ({
      ...actorFields(actor),
      action: change.action,
      resourceType: change.resourceType,
      resourceId: change.resourceId,
      requestId,
    })),
  });
}

/**
 * Writes one event to an organisation's audit log as Admissions OS support,
 * inside a tenant transaction the caller already holds.
 *
 * @param transaction - The tenant client in a transaction, scoped to `orgId`
 * @param orgId - The organisation
 * @param requestId - The admin request
 * @param change - What was changed
 */
export async function recordSupportAuditIn(
  transaction: TenantTransaction,
  orgId: string,
  requestId: string,
  change: AuditedChange,
): Promise<void> {
  await transaction.auditEvent.create({
    data: {
      orgId,
      actorUserId: PLATFORM_SUPPORT_ACTOR_ID,
      actorKind: 'platform_support',
      action: change.action,
      resourceType: change.resourceType,
      resourceId: change.resourceId,
      requestId,
    },
    select: { id: true },
  });
}

/** The context for work done in one organisation by Admissions OS support from the admin portal. */
export function supportActor(orgId: string): Actor {
  // A role is required by the context type. Nothing reads it: the work is the admin route's.
  return { userId: PLATFORM_SUPPORT_ACTOR_ID, orgId, role: 'front_desk', branchIds: [] };
}

/**
 * Copies an admin portal change into the organisation's own audit log, through
 * the tenant client scoped to that organisation (docs/12-platform-admin.md,
 * security control 4).
 *
 * @param db - The database; only its tenant client is used
 * @param copy - The organisation and the resource changed
 * @param action - The admin action, for example `plan.change`
 * @param requestId - The admin request
 */
export async function recordSupportAudit(
  db: Pick<Database, 'tenant'>,
  copy: { orgId: string; resourceType: string; resourceId: string },
  action: string,
  requestId: string,
): Promise<void> {
  await runWithContext({ requestId, actor: supportActor(copy.orgId) }, () =>
    db.tenant.$transaction((transaction) =>
      recordSupportAuditIn(transaction, copy.orgId, requestId, {
        action,
        resourceType: copy.resourceType,
        resourceId: copy.resourceId,
      }),
    ),
  );
}
