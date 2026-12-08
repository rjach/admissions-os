import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';

/**
 * Which WhatsApp conversations a person may see, on top of the organisation
 * the tenant client already enforces (area 9, part B):
 *
 * - owner: every conversation
 * - branch manager and front desk: conversations on their offices' numbers,
 *   and any assigned to them
 * - counsellor: conversations assigned to them, unassigned ones on their
 *   offices' numbers, and ones linked to a student they counsel or a lead they own
 * - documentation officer: conversations linked to a student in their offices
 *   (9 December 2026 review); never leads, never unlinked ones
 * - anyone else: none
 *
 * A conversation belongs to the office of the number it came in on, because
 * that is where its enquiries go (part A). The WhatsApp history stays with the
 * consultancy when staff change (workflow 13): reassigning moves it.
 */

/** The person acting and their membership. */
export interface InboxViewer {
  actor: Actor;
  memberId: string;
}

export type ConversationWhere = NonNullable<
  NonNullable<Parameters<TenantTransaction['conversation']['findMany']>[0]>['where']
>;

const NO_CONVERSATIONS: ConversationWhere = { id: { in: [] } };
/**
 * A bound on the students and leads one counsellor's scope lists by ID. Far
 * above any caseload; past it, the oldest records' conversations are reached
 * through assignment instead. Less access, never more.
 */
const MAX_LINKED_RECORDS = 2000;
const MAX_OFFICE_NUMBERS = 50;

/** Matches a conversation nobody is assigned to, whether the field is null or was never written. */
export const UNASSIGNED: ConversationWhere = {
  OR: [{ assignedMemberId: { isSet: false } }, { assignedMemberId: null }],
};

async function officeChannelIds(db: TenantTransaction, branchIds: readonly string[]) {
  if (branchIds.length === 0) return [];
  const rows = await db.channelAccount.findMany({
    where: { branchId: { in: [...branchIds] } },
    select: { id: true },
    take: MAX_OFFICE_NUMBERS,
  });
  return rows.map((row) => row.id);
}

async function officeStudentIds(db: TenantTransaction, branchIds: readonly string[]) {
  if (branchIds.length === 0) return [];
  const rows = await db.student.findMany({
    where: { branchId: { in: [...branchIds] } },
    orderBy: { id: 'desc' },
    take: MAX_LINKED_RECORDS,
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

async function counsellorRecordIds(db: TenantTransaction, memberId: string) {
  const students = await db.student.findMany({
    where: { counsellorMemberId: memberId },
    orderBy: { id: 'desc' },
    take: MAX_LINKED_RECORDS,
    select: { id: true },
  });
  const leads = await db.lead.findMany({
    where: { ownerMemberId: memberId },
    orderBy: { id: 'desc' },
    take: MAX_LINKED_RECORDS,
    select: { id: true },
  });
  return { studentIds: students.map((row) => row.id), leadIds: leads.map((row) => row.id) };
}

/**
 * @param db - The tenant client
 * @param viewer - The person and their membership
 * @returns A filter to combine with every conversation query
 */
export async function conversationScope(
  db: TenantTransaction,
  viewer: InboxViewer,
): Promise<ConversationWhere> {
  const { actor, memberId } = viewer;
  switch (actor.role) {
    case 'owner':
      return {};
    case 'branch_manager':
    case 'front_desk': {
      const channelIds = await officeChannelIds(db, actor.branchIds);
      return { OR: [{ assignedMemberId: memberId }, { channelAccountId: { in: channelIds } }] };
    }
    case 'counsellor': {
      const channelIds = await officeChannelIds(db, actor.branchIds);
      const { studentIds, leadIds } = await counsellorRecordIds(db, memberId);
      return {
        OR: [
          { assignedMemberId: memberId },
          { AND: [UNASSIGNED, { channelAccountId: { in: channelIds } }] },
          { studentId: { in: studentIds } },
          { leadId: { in: leadIds } },
        ],
      };
    }
    case 'documentation_officer':
      return { studentId: { in: await officeStudentIds(db, actor.branchIds) } };
    case 'finance':
      return NO_CONVERSATIONS;
  }
}

/** The fields every rule on one conversation needs. */
export const CONVERSATION_CORE_FIELDS = {
  id: true,
  channelAccountId: true,
  contactWaId: true,
  leadId: true,
  studentId: true,
  assignedMemberId: true,
  lastInboundAt: true,
  optInAt: true,
  status: true,
} as const;

export interface ConversationCore {
  id: string;
  channelAccountId: string;
  contactWaId: string;
  leadId: string | null;
  studentId: string | null;
  assignedMemberId: string | null;
  lastInboundAt: Date | null;
  optInAt: Date | null;
  status: 'open' | 'closed';
}

/**
 * Loads a conversation the person may see. Outside their scope, or in another
 * organisation, it is "not found", so an ID reveals nothing.
 *
 * @throws AppError not_found
 */
export async function loadVisibleConversation(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
): Promise<ConversationCore> {
  const scope = await conversationScope(db, viewer);
  const conversation = await db.conversation.findFirst({
    where: { AND: [{ id: conversationId }, scope] },
    select: CONVERSATION_CORE_FIELDS,
  });
  if (!conversation) throw notFound('Conversation', { conversationId });
  return conversation;
}
