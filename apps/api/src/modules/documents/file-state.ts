import {
  AWAITING_REVIEW_ITEM_STATUSES,
  SETTLED_ITEM_STATUSES,
  type ChecklistItemStatus,
  type FileReviewState,
} from '@aos/shared';
import { recordAudit } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import type { FileWork } from './file-work';

/**
 * Where a student's file stands, kept on the student for the review queue,
 * and the file approval that a later change to the file cancels.
 */

/**
 * Matches an approval that still counts. On MongoDB `{ revokedAt: null }`
 * alone misses a field that was never written (lesson L-003).
 */
export function activeApprovalWhere() {
  return { OR: [{ revokedAt: { isSet: false } }, { revokedAt: null }] };
}

export type FileApprovalRevokeCause = 'manual' | 'document_changed' | 'checklist_changed';

export interface ActiveApproval {
  id: string;
  approvedByMemberId: string;
  approvedAt: Date;
}

/** The student's file approval that still counts, if any. */
export async function findActiveApproval(
  db: TenantTransaction,
  studentId: string,
): Promise<ActiveApproval | null> {
  return db.fileApproval.findFirst({
    where: { AND: [{ studentId }, activeApprovalWhere()] },
    orderBy: { id: 'desc' },
    select: { id: true, approvedByMemberId: true, approvedAt: true },
  });
}

/**
 * Cancels the student's file approval because the file changed after it was
 * given, and writes `file.revoke` to the audit log in the same transaction.
 * A file approved on Monday must not count for a file changed on Tuesday.
 *
 * @returns The ID of the approval cancelled, or null when there was none
 */
export async function revokeActiveApproval(
  work: FileWork,
  studentId: string,
  cause: FileApprovalRevokeCause,
  reason: string | null = null,
): Promise<string | null> {
  const active = await findActiveApproval(work.db, studentId);
  if (!active) return null;
  await work.db.fileApproval.update({
    where: { id: active.id },
    data: {
      revokedAt: work.now,
      revokeCause: cause,
      revokedByMemberId: work.memberId,
      revokeReason: reason,
    },
    select: { id: true },
  });
  await recordAudit(work.db, work.auditActor, work.requestId, {
    action: 'file.revoke',
    resourceType: 'student',
    resourceId: studentId,
  });
  return active.id;
}

export interface FileFacts {
  hasChecklist: boolean;
  undeterminedCount: number;
  statusCounts: Partial<Record<ChecklistItemStatus, number>>;
  hasActiveApproval: boolean;
}

/**
 * Decides where a file stands. Documents waiting for a person come first;
 * a file is ready for approval only when every item it needs is approved or
 * marked not applicable and no rule is left undecided.
 *
 * @returns The state for the review queue
 */
export function fileReviewStateOf(facts: FileFacts): FileReviewState {
  const count = (statuses: readonly ChecklistItemStatus[]) =>
    statuses.reduce((total, status) => total + (facts.statusCounts[status] ?? 0), 0);
  const total = Object.values(facts.statusCounts).reduce((sum, value) => sum + value, 0);
  if (count(AWAITING_REVIEW_ITEM_STATUSES) > 0) return 'documents_awaiting_review';
  if (facts.hasActiveApproval) return 'approved';
  const settled = count(SETTLED_ITEM_STATUSES);
  const complete =
    facts.hasChecklist && facts.undeterminedCount === 0 && total > 0 && settled === total;
  return complete ? 'ready_for_approval' : 'none';
}

/**
 * Counts a student's current checklist items by status, in one query.
 */
export async function countItemsByStatus(
  db: TenantTransaction,
  studentId: string,
): Promise<Partial<Record<ChecklistItemStatus, number>>> {
  const groups = await db.checklistItem.groupBy({
    by: ['status'],
    where: { studentId, inCurrentChecklist: true },
    _count: { _all: true },
  });
  return Object.fromEntries(groups.map((group) => [group.status, group._count._all]));
}

/**
 * Recomputes where the student's file stands and saves it on the student
 * when it changed, with the time it changed, so the queue lists the longest
 * wait first. Call after every change to items, approvals or the checklist,
 * in the same transaction.
 *
 * @returns The state now
 */
export async function refreshFileReviewState(
  work: FileWork,
  studentId: string,
): Promise<FileReviewState> {
  const { db } = work;
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId },
    select: { undetermined: true },
  });
  const state = fileReviewStateOf({
    hasChecklist: checklist !== null,
    undeterminedCount: checklist?.undetermined.length ?? 0,
    statusCounts: await countItemsByStatus(db, studentId),
    hasActiveApproval: (await findActiveApproval(db, studentId)) !== null,
  });
  const student = await db.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { fileReviewState: true },
  });
  if ((student.fileReviewState ?? 'none') !== state) {
    await db.student.update({
      where: { id: studentId },
      data: { fileReviewState: state, fileReviewStateAt: work.now },
      select: { id: true },
    });
  }
  return state;
}
