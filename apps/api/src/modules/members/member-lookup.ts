import type { MemberRef, Role } from '@aos/shared';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../../platform/audit/audit';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';

/**
 * Colleagues as other modules need them. People inside an organisation are
 * referred to by membership ID, because a person's name belongs to the
 * membership (docs/04-data-model.md, "membership").
 */

/** Roles that may be a student's counsellor or a lead's owner. */
export const COUNSELLOR_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];
/** Roles that may be a student's documentation officer. */
export const DOCUMENTATION_OFFICER_ROLES: readonly Role[] = [
  'owner',
  'branch_manager',
  'documentation_officer',
];

export interface ActiveMember {
  id: string;
  role: Role;
  branchIds: string[];
}

/**
 * Stands in for the membership of Admissions OS support in a support session.
 * Support has no membership: it reads with the owner's scope, which never
 * narrows by member, and the route pipeline refuses its changes, so this ID is
 * never written to a record.
 */
export const SUPPORT_MEMBER_ID = PLATFORM_SUPPORT_ACTOR_ID;

/**
 * The membership ID of the person acting. The session resolver has already
 * checked that it is active. For Admissions OS support it is SUPPORT_MEMBER_ID.
 *
 * @throws AppError not_found if the membership has gone since the session was resolved
 */
export async function findActorMemberId(db: TenantTransaction, actor: Actor): Promise<string> {
  if (actor.kind === 'support') return SUPPORT_MEMBER_ID;
  const membership = await db.membership.findFirst({
    where: { userId: actor.userId, status: 'active' },
    select: { id: true },
  });
  if (!membership) throw notFound('Member', { userId: actor.userId });
  return membership.id;
}

/**
 * Loads an active member of the organisation, optionally requiring a role.
 *
 * @param memberId - A membership ID from the request: a claim until loaded here
 * @param allowedRoles - When given, the member must hold one of these roles
 * @throws AppError not_found for a member outside the organisation or not active;
 *   invalid_input for a member whose role cannot take this work
 */
export async function loadActiveMember(
  db: TenantTransaction,
  memberId: string,
  allowedRoles?: readonly Role[],
): Promise<ActiveMember> {
  const member = await db.membership.findUnique({
    where: { id: memberId },
    select: { id: true, role: true, status: true, branchIds: true },
  });
  if (member?.status !== 'active') throw notFound('Member', { memberId });
  if (allowedRoles && !allowedRoles.includes(member.role)) {
    throw new AppError('invalid_input', 'This person’s role cannot take this work', {
      logContext: { memberId },
    });
  }
  return { id: member.id, role: member.role, branchIds: member.branchIds };
}

/** Names of members, by membership ID, in one query. */
export type MemberNames = ReadonlyMap<string, string>;

/**
 * Loads the names of the given members in one query. Deactivated members keep
 * their name, so history still reads correctly.
 *
 * @param memberIds - IDs, with nulls and repeats allowed
 */
export async function loadMemberNames(
  db: TenantTransaction,
  memberIds: readonly (string | null | undefined)[],
): Promise<MemberNames> {
  const unique = [...new Set(memberIds.filter((id): id is string => typeof id === 'string'))];
  if (unique.length === 0) return new Map();
  const rows = await db.membership.findMany({
    where: { id: { in: unique } },
    select: { id: true, displayName: true },
  });
  return new Map(rows.map((row) => [row.id, row.displayName]));
}

/**
 * Loads names of members by their user IDs, for audit events, which record the user.
 *
 * @returns Membership ID and name by user ID
 */
export async function loadMembersByUserId(
  db: TenantTransaction,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, MemberRef>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const rows = await db.membership.findMany({
    where: { userId: { in: unique } },
    select: { id: true, userId: true, displayName: true },
  });
  return new Map(rows.map((row) => [row.userId, { id: row.id, name: row.displayName }]));
}

/**
 * A reference to a member for an output, or null when there is none.
 *
 * @param names - From loadMemberNames
 * @param memberId - The stored membership ID, if any
 */
export function memberRef(names: MemberNames, memberId: string | null): MemberRef | null {
  if (memberId === null) return null;
  const name = names.get(memberId);
  return name === undefined ? null : { id: memberId, name };
}

/**
 * Which of these colleagues have at least one degree or training on the staff
 * register (compliance area) that is not removed.
 *
 * @param memberIds - Bounded by the caller
 */
export async function membersWithQualificationRecord(
  db: TenantTransaction,
  memberIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (memberIds.length === 0) return new Set();
  const rows = await db.staffQualification.findMany({
    where: {
      AND: [
        { memberId: { in: [...memberIds] } },
        { OR: [{ removedAt: { isSet: false } }, { removedAt: null }] },
      ],
    },
    select: { memberId: true },
  });
  return new Set(rows.map((row) => row.memberId));
}
