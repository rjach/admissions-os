import {
  EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE,
  isEmailDomainAllowed,
  ObjectIdSchema,
  type InviteMemberBody,
  type Member,
  type PageQuery,
  type Role,
} from '@aos/shared';
import { formatInviteToken } from '../../platform/auth/invite-token';
import { createToken, hashToken } from '../../platform/auth/tokens';
import type { Actor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';

/** An invite link stops working after this long. */
export const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60_000;
/** How often one membership's invite may be sent again within the resend window. */
export const MAX_INVITE_RESENDS_PER_DAY = 5;
export const INVITE_RESEND_WINDOW_MS = 24 * 60 * 60_000;
const INVITE_PATH = '/accept-invite';
const INVITE_RESENT_TOO_OFTEN =
  'This invite was sent again too many times in the last day. Try again later';

export interface MemberPage {
  items: Member[];
  nextCursor: string | null;
}

/**
 * One page of the organisation's members, oldest first.
 *
 * @param db - The tenant client
 * @param directory - For emails, which live on the global user
 * @param page - Cursor and limit from PageQuerySchema
 * @throws AppError invalid_input for a cursor that is not a member ID
 */
export async function listMembers(
  db: TenantTransaction,
  directory: DirectoryDb,
  page: PageQuery,
): Promise<MemberPage> {
  if (page.cursor !== undefined && !ObjectIdSchema.safeParse(page.cursor).success) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
  const rows = await db.membership.findMany({
    where: page.cursor ? { id: { gt: page.cursor } } : {},
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: {
      id: true,
      userId: true,
      displayName: true,
      role: true,
      status: true,
      branchIds: true,
    },
  });
  const pageRows = rows.slice(0, page.limit);
  const users = await directory.user.findMany({
    where: { id: { in: pageRows.map((row) => row.userId) } },
    select: { id: true, email: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  const items = pageRows.map((row) => ({
    id: row.id,
    name: row.displayName,
    email: userById.get(row.userId)?.email ?? '',
    role: row.role,
    status: row.status,
    branchIds: row.branchIds,
  }));
  const hasMore = rows.length > page.limit;
  return { items, nextCursor: hasMore ? (pageRows.at(-1)?.id ?? null) : null };
}

async function assertBranchesInOrganisation(
  db: TenantTransaction,
  branchIds: readonly string[],
): Promise<void> {
  const unique = [...new Set(branchIds)];
  if (unique.length === 0) return;
  const found = await db.branch.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw notFound('Branch');
}

async function findOrCreateUser(
  directory: DirectoryDb,
  email: string,
  orgId: string,
): Promise<string> {
  const existing = await directory.user.findUnique({
    where: { email },
    select: { id: true, membershipOrgIds: true },
  });
  if (!existing) {
    const created = await directory.user.create({
      data: { email, membershipOrgIds: [orgId], createdByOrgId: orgId },
      select: { id: true },
    });
    return created.id;
  }
  if (!existing.membershipOrgIds.includes(orgId)) {
    await directory.user.update({
      where: { id: existing.id },
      data: { membershipOrgIds: { push: orgId } },
      select: { id: true },
    });
  }
  return existing.id;
}

/** The resends still inside the window. Older ones are dropped, so the list stays short. */
function recentResends(resentAt: readonly Date[], now: Date): Date[] {
  const windowStart = now.getTime() - INVITE_RESEND_WINDOW_MS;
  return resentAt.filter((sentAt) => sentAt.getTime() > windowStart);
}

export interface Invitation {
  email: string;
  name: string;
  role: Role;
  branchIds: string[];
}

/**
 * Refuses an invite to an address outside the owner's allowed domains. An
 * empty list, or no settings yet, allows every domain. Checked before anyone
 * is created, so a refused invite leaves nothing behind.
 *
 * @throws AppError email_domain_not_allowed, never echoing the address
 */
async function assertEmailDomainAllowed(db: TenantTransaction, email: string): Promise<void> {
  const profile = await db.organisationProfile.findFirst({
    select: { allowedEmailDomains: true },
  });
  if (isEmailDomainAllowed(email, profile?.allowedEmailDomains ?? [])) return;
  throw new AppError('email_domain_not_allowed', EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE);
}

/**
 * Invites a person to the organisation, or renews the invite of someone
 * invited or deactivated before. The secret is returned once, inside the
 * link, and only its hash is stored.
 *
 * @param inviter - The organisation, and the member inviting (null for the dev seed)
 * @param invitation - Who, with which role and branches
 * @param context - The time and the web app origin for the link
 * @returns The membership ID and the invite link, with the token in the fragment
 *   so it never reaches a server log
 * @throws AppError conflict when the person is already an active member, or the invite
 *   was sent again too often in the resend window; not_found for a branch outside the organisation;
 *   email_domain_not_allowed when the owner listed domains and the address is on none of them
 */
export async function inviteMember(
  db: TenantTransaction,
  directory: DirectoryDb,
  inviter: { orgId: string; userId: string | null },
  invitation: Invitation,
  context: { now: Date; webOrigin: string },
): Promise<{ memberId: string; inviteUrl: string }> {
  await assertBranchesInOrganisation(db, invitation.branchIds);
  await assertEmailDomainAllowed(db, invitation.email);
  const userId = await findOrCreateUser(directory, invitation.email, inviter.orgId);
  const existing = await db.membership.findFirst({
    where: { userId },
    select: { id: true, status: true, inviteResentAt: true },
  });
  if (existing?.status === 'active') {
    throw new AppError('conflict', 'This person is already a member', {
      logContext: { memberId: existing.id },
    });
  }
  const resentAt = existing ? recentResends(existing.inviteResentAt, context.now) : [];
  if (existing && resentAt.length >= MAX_INVITE_RESENDS_PER_DAY) {
    throw new AppError('conflict', INVITE_RESENT_TOO_OFTEN, {
      logContext: { memberId: existing.id },
    });
  }

  const secret = createToken();
  const invite = {
    role: invitation.role,
    displayName: invitation.name,
    branchIds: invitation.branchIds,
    status: 'invited' as const,
    inviteTokenHash: hashToken(secret),
    inviteExpiresAt: new Date(context.now.getTime() + INVITE_LIFETIME_MS),
    // Audited failures belong to one secret. The new secret starts at zero.
    inviteFailedAttemptCount: 0,
    invitedByUserId: inviter.userId,
  };
  const membership = existing
    ? await db.membership.update({
        where: { id: existing.id },
        data: { ...invite, inviteResentAt: [...resentAt, context.now] },
        select: { id: true },
      })
    : await db.membership.create({
        data: { ...invite, orgId: inviter.orgId, userId },
        select: { id: true },
      });

  const token = formatInviteToken({ orgId: inviter.orgId, membershipId: membership.id, secret });
  return {
    memberId: membership.id,
    inviteUrl: `${context.webOrigin}${INVITE_PATH}#token=${token}`,
  };
}

/** @param body - The validated request body, whose role is never owner */
export function invitationFrom(body: InviteMemberBody): Invitation {
  return { email: body.email, name: body.name, role: body.role, branchIds: body.branchIds };
}

async function loadMemberToManage(
  db: TenantTransaction,
  actor: Actor,
  memberId: string,
): Promise<{ id: string; userId: string; status: string }> {
  const member = await db.membership.findUnique({
    where: { id: memberId },
    select: { id: true, userId: true, role: true, status: true },
  });
  if (!member) throw notFound('Member', { memberId });
  if (member.userId === actor.userId) {
    // An owner who demotes or deactivates themself can leave nobody able to manage the team.
    throw new AppError('conflict', 'You cannot change your own role or deactivate yourself');
  }
  if (member.role === 'owner') {
    // Owners are made by our own onboarding, not by the team screen, and one
    // owner must not be able to demote or lock out another.
    throw new AppError('conflict', 'An owner cannot be changed or deactivated here', {
      logContext: { memberId },
    });
  }
  if (member.status === 'deactivated') {
    throw new AppError('conflict', 'This member is deactivated', { logContext: { memberId } });
  }
  return member;
}

/** Ends a member's sessions in one organisation. Provided by platform/auth. */
export type RevokeMemberSessions = (userId: string, orgId: string) => Promise<number>;

/**
 * Changes a member's role and signs them out of this organisation everywhere.
 *
 * @throws AppError not_found for a member outside the organisation; conflict for
 *   oneself, an owner or a deactivated member
 */

export async function changeMemberRole(
  db: TenantTransaction,
  revokeMemberSessions: RevokeMemberSessions,
  actor: Actor,
  change: { memberId: string; role: Role },
): Promise<{ memberId: string }> {
  const member = await loadMemberToManage(db, actor, change.memberId);
  await db.membership.update({
    where: { id: member.id },
    data: { role: change.role },
    select: { id: true },
  });
  await revokeMemberSessions(member.userId, actor.orgId);
  return { memberId: member.id };
}

/**
 * Deactivates a member, cancels any open invite, and signs them out of this
 * organisation everywhere.
 *
 * @throws AppError not_found for a member outside the organisation; conflict for
 *   oneself, an owner or a member already deactivated
 */
export async function deactivateMember(
  db: TenantTransaction,
  revokeMemberSessions: RevokeMemberSessions,
  actor: Actor,
  change: { memberId: string },
): Promise<{ memberId: string }> {
  const member = await loadMemberToManage(db, actor, change.memberId);
  await db.membership.update({
    where: { id: member.id },
    data: { status: 'deactivated', inviteTokenHash: null, inviteExpiresAt: null },
    select: { id: true },
  });
  await revokeMemberSessions(member.userId, actor.orgId);
  return { memberId: member.id };
}
