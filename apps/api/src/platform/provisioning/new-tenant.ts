import { recordSupportAuditIn, supportActor } from '../audit/audit';
import { runWithContext } from '../context';
import type { Database, DirectoryDb, TenantTransaction } from '../db/database';
import { AppError } from '../errors';
import type { FieldKey } from '../field-encryption';
import { enqueueTenantEmail } from '../email/email-outbox';
import { staffInviteEmail } from '../email/resend-email';

/*
  The tenant side of a new organisation: its first branch and the owner's
  invite. It is the only way the admin portal writes into a tenant, so admin
  modules never hold the tenant client or the directory, and never set a
  tenant context themselves. It refuses an organisation that already has
  members, so it cannot be used to add an owner to a live customer.
*/

export interface NewTenantSetUp {
  branchName: string;
  ownerName: string;
  ownerEmail: string;
}

export interface ProvisioningRequest {
  requestId: string;
  now: Date;
}

/** The customer invite flow, passed in so platform code never imports a module. */
export type InviteOwner = (
  db: TenantTransaction,
  directory: DirectoryDb,
  inviter: { orgId: string; userId: string | null },
  invitation: { email: string; name: string; role: 'owner'; branchIds: string[] },
  context: { now: Date; webOrigin: string },
) => Promise<{ memberId: string; inviteUrl: string }>;

export type ProvisionNewTenant = (
  orgId: string,
  setUp: NewTenantSetUp,
  request: ProvisioningRequest,
) => Promise<{ inviteUrl: string }>;

export type ReissueOwnerInvite = (
  orgId: string,
  request: ProvisioningRequest,
) => Promise<{ organisationId: string; inviteUrl: string; email: string }>;

interface ProvisioningDependencies {
  db: Pick<Database, 'tenant' | 'directory'>;
  inviteOwner: InviteOwner;
  webOrigin: string;
  emailOutboxKey?: FieldKey;
}

/**
 * Creates the function the admin portal calls to set up a new tenant.
 *
 * @param dependencies - The tenant client and directory, the customer invite flow, and the web origin for the invite link
 * @returns `provisionNewTenant(orgId, setUp, request)`, which writes the first branch,
 *   the owner invite and both audit events as Admissions OS support, in one tenant
 *   transaction. It throws `conflict` when the organisation already has members.
 */
export function createNewTenantProvisioning(
  dependencies: ProvisioningDependencies,
): ProvisionNewTenant {
  const { db, inviteOwner, webOrigin } = dependencies;

  return (orgId, setUp, request) =>
    runWithContext({ requestId: request.requestId, actor: supportActor(orgId) }, () =>
      db.tenant.$transaction(async (transaction) => {
        if ((await transaction.membership.count()) > 0) {
          throw new AppError('conflict', 'This organisation already has members');
        }
        const branch = await transaction.branch.create({
          data: { orgId, name: setUp.branchName },
          select: { id: true },
        });
        const invite = await inviteOwner(
          transaction,
          db.directory,
          { orgId, userId: null },
          { email: setUp.ownerEmail, name: setUp.ownerName, role: 'owner', branchIds: [] },
          { now: request.now, webOrigin },
        );
        for (const change of [
          { action: 'branch.create', resourceType: 'branch', resourceId: branch.id },
          { action: 'member.invite', resourceType: 'member', resourceId: invite.memberId },
        ]) {
          await recordSupportAuditIn(transaction, orgId, request.requestId, change);
        }
        return { inviteUrl: invite.inviteUrl };
      }),
    );
}

/** Reissues only the existing invited owner's link; a live owner cannot be replaced here. */
export function createOwnerInviteReissue(
  dependencies: ProvisioningDependencies,
): ReissueOwnerInvite {
  const { db, inviteOwner, webOrigin } = dependencies;
  return (orgId, request) =>
    runWithContext({ requestId: request.requestId, actor: supportActor(orgId) }, () =>
      db.tenant.$transaction(async (transaction) => {
        const owner = await transaction.membership.findFirst({
          where: { role: 'owner', status: 'invited' },
          select: { id: true, userId: true, displayName: true },
        });
        if (!owner) throw new AppError('conflict', 'No pending owner invitation can be reissued');
        const user = await db.directory.user.findUnique({
          where: { id: owner.userId },
          select: { email: true },
        });
        if (!user) throw new AppError('conflict', 'Owner account is unavailable');
        const invite = await inviteOwner(
          transaction,
          db.directory,
          { orgId, userId: null },
          { email: user.email, name: owner.displayName, role: 'owner', branchIds: [] },
          { now: request.now, webOrigin },
        );
        await recordSupportAuditIn(transaction, orgId, request.requestId, {
          action: 'member.invite',
          resourceType: 'member',
          resourceId: invite.memberId,
        });
        if (dependencies.emailOutboxKey) {
          await enqueueTenantEmail(
            transaction,
            dependencies.emailOutboxKey,
            orgId,
            staffInviteEmail(user.email, invite.inviteUrl),
          );
        }
        return { organisationId: orgId, inviteUrl: invite.inviteUrl, email: user.email };
      }),
    );
}
