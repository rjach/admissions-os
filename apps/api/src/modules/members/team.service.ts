import {
  can,
  CLOSED_STUDENT_STAGES,
  CONVERTIBLE_LEAD_STAGES,
  ObjectIdSchema,
  type MemberDirectoryEntry,
  type PageQuery,
  type Role,
} from '@aos/shared';
import { recordAuditEvents, type AuditedChange } from '../../platform/audit/audit';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import {
  COUNSELLOR_ROLES,
  DOCUMENTATION_OFFICER_ROLES,
  loadActiveMember,
  membersWithQualificationRecord,
} from './member-lookup';

const INVALID_CURSOR = new AppError('invalid_input', 'The request is not valid', {
  issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
});

/**
 * One page of active colleagues, for choosing a person by name. Every role
 * may read it: it holds names, roles and branches, never emails.
 *
 * @throws AppError invalid_input for a cursor that is not a member ID
 */
export async function listMemberDirectory(
  db: TenantTransaction,
  page: PageQuery,
): Promise<{ items: MemberDirectoryEntry[]; nextCursor: string | null }> {
  if (page.cursor !== undefined && !ObjectIdSchema.safeParse(page.cursor).success) {
    throw INVALID_CURSOR;
  }
  const rows = await db.membership.findMany({
    where: { status: 'active', ...(page.cursor ? { id: { gt: page.cursor } } : {}) },
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: { id: true, displayName: true, role: true, branchIds: true },
  });
  const pageRows = rows.slice(0, page.limit);
  const qualified = await membersWithQualificationRecord(
    db,
    pageRows.map((row) => row.id),
  );
  return {
    items: pageRows.map((row) => ({
      id: row.id,
      name: row.displayName,
      role: row.role,
      branchIds: row.branchIds,
      hasQualificationRecord: qualified.has(row.id),
    })),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/** Matches a branch that has not been closed (L-003: an unset field is not null on MongoDB). */
export const OPEN_BRANCH = { OR: [{ closedAt: { isSet: false } }, { closedAt: null }] };

/**
 * Sets the offices a member works in. Branch scope is read from the
 * membership on every request, so the change applies on their next request.
 *
 * @throws AppError not_found for a member or branch outside the organisation, or a closed branch
 */
export async function setMemberBranches(
  db: TenantTransaction,
  change: { memberId: string; branchIds: readonly string[] },
): Promise<{ memberId: string }> {
  const member = await db.membership.findUnique({
    where: { id: change.memberId },
    select: { id: true },
  });
  if (!member) throw notFound('Member', { memberId: change.memberId });
  const unique = [...new Set(change.branchIds)];
  if (unique.length > 0) {
    const found = await db.branch.count({ where: { id: { in: unique }, ...OPEN_BRANCH } });
    if (found !== unique.length) throw notFound('Branch');
  }
  await db.membership.update({
    where: { id: member.id },
    data: { branchIds: unique },
    select: { id: true },
  });
  return { memberId: member.id };
}

interface WorkToMove {
  counselledStudentIds: string[];
  documentedStudentIds: string[];
  leadIds: string[];
  taskIds: string[];
  conversationIds: string[];
}

async function findWorkOf(db: TenantTransaction, memberId: string): Promise<WorkToMove> {
  const activeStudent = { stage: { notIn: [...CLOSED_STUDENT_STAGES] } };
  // In sequence: queries inside a MongoDB transaction share one session.
  const counselled = await db.student.findMany({
    where: { counsellorMemberId: memberId, ...activeStudent },
    select: { id: true },
  });
  const documented = await db.student.findMany({
    where: { documentationOfficerMemberId: memberId, ...activeStudent },
    select: { id: true },
  });
  const leads = await db.lead.findMany({
    where: { ownerMemberId: memberId, stage: { in: [...CONVERTIBLE_LEAD_STAGES] } },
    select: { id: true },
  });
  const tasks = await db.task.findMany({
    where: { assigneeMemberId: memberId, state: 'open' },
    select: { id: true },
  });
  // Open and closed: a closed conversation reopens when the contact writes again.
  const conversations = await db.conversation.findMany({
    where: { assignedMemberId: memberId },
    select: { id: true },
  });
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
  return {
    counselledStudentIds: ids(counselled),
    documentedStudentIds: ids(documented),
    leadIds: ids(leads),
    taskIds: ids(tasks),
    conversationIds: ids(conversations),
  };
}

function assertTargetCanTake(work: WorkToMove, targetRole: Role, targetId: string): void {
  const needsCounsellor = work.counselledStudentIds.length > 0 || work.leadIds.length > 0;
  const needsOfficer = work.documentedStudentIds.length > 0;
  const needsInbox = work.conversationIds.length > 0;
  const fits =
    (!needsCounsellor || COUNSELLOR_ROLES.includes(targetRole)) &&
    (!needsOfficer || DOCUMENTATION_OFFICER_ROLES.includes(targetRole)) &&
    // The same rule as assigning a conversation by hand.
    (!needsInbox || can(targetRole, 'inbox.update'));
  if (!fits) {
    throw new AppError('conflict', 'This person’s role cannot take all of this work', {
      logContext: { memberId: targetId },
    });
  }
}

function auditChangesFor(work: WorkToMove): AuditedChange[] {
  const events = (action: string, resourceType: string, ids: string[]) =>
    ids.map((resourceId) => ({ action, resourceType, resourceId }));
  const studentIds = [...new Set([...work.counselledStudentIds, ...work.documentedStudentIds])];
  return [
    ...events('student.assign', 'student', studentIds),
    ...events('lead.assign', 'lead', work.leadIds),
    ...events('task.update', 'task', work.taskIds),
    ...events('conversation.assign', 'conversation', work.conversationIds),
  ];
}

/**
 * Moves a member's active students, open leads, open tasks and assigned
 * WhatsApp conversations to another active member, in bulk
 * (docs/03-workflows.md, step 13). Usually done when
 * someone leaves, before or after deactivating them. Writes one audit event
 * per record moved, in the same transaction, so each student's timeline shows it.
 *
 * @param change - From whom, to whom
 * @returns How many students, leads, tasks and conversations moved
 * @throws AppError not_found for a member outside the organisation or an inactive target;
 *   conflict when both are the same person or the target's role cannot take the work
 */
export async function reassignMemberWork(
  db: TenantTransaction,
  actor: Actor,
  requestId: string,
  change: { fromMemberId: string; toMemberId: string },
): Promise<{
  memberId: string;
  students: number;
  leads: number;
  tasks: number;
  conversations: number;
}> {
  if (change.fromMemberId === change.toMemberId) {
    throw new AppError('conflict', 'Choose a different person to take this work');
  }
  const from = await db.membership.findUnique({
    where: { id: change.fromMemberId },
    select: { id: true },
  });
  if (!from) throw notFound('Member', { memberId: change.fromMemberId });
  const target = await loadActiveMember(db, change.toMemberId);
  const work = await findWorkOf(db, from.id);
  assertTargetCanTake(work, target.role, target.id);

  await db.student.updateMany({
    where: { id: { in: work.counselledStudentIds } },
    data: { counsellorMemberId: target.id },
  });
  await db.student.updateMany({
    where: { id: { in: work.documentedStudentIds } },
    data: { documentationOfficerMemberId: target.id },
  });
  // Applications copy their student's scope for the board (docs/04-data-model.md, area 4).
  // Written here rather than through the students module, which already imports this one.
  await db.application.updateMany({
    where: { studentId: { in: work.counselledStudentIds } },
    data: { counsellorMemberId: target.id },
  });
  await db.application.updateMany({
    where: { studentId: { in: work.documentedStudentIds } },
    data: { documentationOfficerMemberId: target.id },
  });
  // Visa cases copy it too (docs/04-data-model.md, area 5).
  await db.visaCase.updateMany({
    where: { studentId: { in: work.counselledStudentIds } },
    data: { counsellorMemberId: target.id },
  });
  await db.visaCase.updateMany({
    where: { studentId: { in: work.documentedStudentIds } },
    data: { documentationOfficerMemberId: target.id },
  });
  // Fee records copy the counsellor (docs/04-data-model.md, area 6).
  const counselled = { studentId: { in: work.counselledStudentIds } };
  const newCounsellor = { counsellorMemberId: target.id };
  await db.invoice.updateMany({ where: counselled, data: newCounsellor });
  await db.receipt.updateMany({ where: counselled, data: newCounsellor });
  await db.refund.updateMany({ where: counselled, data: newCounsellor });
  await db.lead.updateMany({
    where: { id: { in: work.leadIds } },
    data: { ownerMemberId: target.id },
  });
  await db.task.updateMany({
    where: { id: { in: work.taskIds } },
    data: { assigneeMemberId: target.id },
  });
  await db.conversation.updateMany({
    where: { id: { in: work.conversationIds } },
    data: { assignedMemberId: target.id },
  });
  await recordAuditEvents(db, actor, requestId, auditChangesFor(work));

  const studentCount = new Set([...work.counselledStudentIds, ...work.documentedStudentIds]).size;
  return {
    memberId: from.id,
    students: studentCount,
    leads: work.leadIds.length,
    tasks: work.taskIds.length,
    conversations: work.conversationIds.length,
  };
}
