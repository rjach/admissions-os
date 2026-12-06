import {
  canMoveChecklistItem,
  ObjectIdSchema,
  QUEUED_FILE_REVIEW_STATES,
  SETTLED_ITEM_STATUSES,
  type ChecklistItemStatus,
  type ReviewQueueFile,
  type ReviewQueueQuery,
} from '@aos/shared';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef } from '../members';
import { studentScope, type StudentWhere } from '../students';
import { loadItem, moveItem } from './checklist.service';
import {
  countItemsByStatus,
  findActiveApproval,
  refreshFileReviewState,
  revokeActiveApproval,
} from './file-state';
import { assertPermittedWording, loadVisibleFile, type StaffFileWork } from './file-work';

/**
 * Human review of a student's file (`docs/03-workflows.md`, step 4): a
 * reviewer opens each document, approves it or returns it with a reason the
 * student sees, and a named person approves the whole file. Nothing here
 * judges whether a document is genuine.
 */

async function loadCurrentChecklistDocument(
  work: StaffFileWork,
  request: { studentId: string; documentId: string },
) {
  const student = await loadVisibleFile(work, request.studentId);
  const document = await work.db.document.findFirst({
    where: { id: request.documentId, studentId: student.id, purpose: 'checklist' },
    select: { id: true, status: true, checklistItemId: true },
  });
  if (!document?.checklistItemId) throw notFound('Document', { documentId: request.documentId });
  if (document.status !== 'current') {
    throw new AppError('conflict', 'Only the current version of a document can be reviewed', {
      logContext: { documentId: document.id },
    });
  }
  const item = await loadItem(work.db, student.id, document.checklistItemId);
  if (item.currentDocumentId !== document.id) throw notFound('Document');
  return { studentId: student.id, document, item };
}

function assertMove(from: ChecklistItemStatus, to: ChecklistItemStatus, itemId: string): void {
  if (!canMoveChecklistItem(from, to)) {
    throw new AppError('conflict', 'This document cannot move to that status from where it is', {
      logContext: { itemId, from, to },
    });
  }
}

/**
 * Marks the current version of a document as opened by this reviewer, so
 * colleagues can see who is looking at it.
 *
 * @throws AppError not_found outside scope; conflict when it is not waiting for review
 */
export async function startDocumentReview(
  work: StaffFileWork,
  request: { studentId: string; documentId: string },
): Promise<{ studentId: string; documentId: string }> {
  const { studentId, document, item } = await loadCurrentChecklistDocument(work, request);
  assertMove(item.status, 'in_review', item.id);
  await moveItem(work.db, item, { status: 'in_review', reviewerMemberId: work.memberId });
  return { studentId, documentId: document.id };
}

/**
 * Approves the current version of a document. The decision names the
 * reviewer and the time, on the item and on that exact file.
 *
 * @throws AppError not_found outside scope; conflict when it is not waiting for review
 */
export async function approveDocument(
  work: StaffFileWork,
  request: { studentId: string; documentId: string },
): Promise<{ studentId: string; documentId: string }> {
  const { studentId, document, item } = await loadCurrentChecklistDocument(work, request);
  assertMove(item.status, 'approved', item.id);
  await moveItem(work.db, item, {
    status: 'approved',
    statusReason: null,
    decidedByMemberId: work.memberId,
    decidedAt: work.now,
  });
  await work.db.document.update({
    where: { id: document.id },
    data: {
      decision: 'approved',
      decisionReason: null,
      decidedByMemberId: work.memberId,
      decidedAt: work.now,
    },
    select: { id: true },
  });
  await refreshFileReviewState(work, studentId);
  return { studentId, documentId: document.id };
}

/**
 * Returns the current version of a document with a reason the student will
 * read. The reason says what is missing or what differs; wording that judges
 * the document or promises an outcome is refused. A file approval stops counting.
 *
 * @throws AppError not_found outside scope; conflict from a status that cannot be returned;
 *   invalid_input for forbidden wording
 */
export async function returnDocument(
  work: StaffFileWork,
  request: { studentId: string; documentId: string; reason: string },
): Promise<{ studentId: string; documentId: string }> {
  assertPermittedWording(request.reason, 'body.reason');
  const { studentId, document, item } = await loadCurrentChecklistDocument(work, request);
  assertMove(item.status, 'returned', item.id);
  await moveItem(work.db, item, {
    status: 'returned',
    statusReason: request.reason,
    decidedByMemberId: work.memberId,
    decidedAt: work.now,
  });
  await work.db.document.update({
    where: { id: document.id },
    data: {
      decision: 'returned',
      decisionReason: request.reason,
      decidedByMemberId: work.memberId,
      decidedAt: work.now,
    },
    select: { id: true },
  });
  await revokeActiveApproval(work, studentId, 'document_changed');
  await refreshFileReviewState(work, studentId);
  return { studentId, documentId: document.id };
}

/**
 * Why a file cannot be approved yet, in the order a person would fix it.
 * Returned as codes the web app words.
 */
export const FILE_APPROVAL_BLOCKERS = [
  'no_checklist',
  'undetermined_rules',
  'no_items',
  'items_not_settled',
  'open_findings',
  'already_approved',
] as const;
export type FileApprovalBlocker = (typeof FILE_APPROVAL_BLOCKERS)[number];

/**
 * The file approval gate (`docs/03-workflows.md`, step 4): a named person
 * approves the file as complete and consistent. Every current item must be
 * approved or not applicable, every pack rule decided, and no finding open.
 *
 * @throws AppError not_found outside scope; conflict naming the first thing that blocks approval
 */
export async function approveFile(
  work: StaffFileWork,
  studentId: string,
): Promise<{ studentId: string; approvalId: string }> {
  const { db, actor } = work;
  const student = await loadVisibleFile(work, studentId);
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId: student.id },
    select: { id: true, generation: true, undetermined: { select: { ruleId: true } } },
  });
  const counts = await countItemsByStatus(db, student.id);
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const settled = SETTLED_ITEM_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  const openFindings = await db.documentFinding.count({
    where: { studentId: student.id, status: 'open' },
  });
  const active = await findActiveApproval(db, student.id);

  const blocker: FileApprovalBlocker | undefined = !checklist
    ? 'no_checklist'
    : checklist.undetermined.length > 0
      ? 'undetermined_rules'
      : total === 0
        ? 'no_items'
        : settled !== total
          ? 'items_not_settled'
          : openFindings > 0
            ? 'open_findings'
            : active
              ? 'already_approved'
              : undefined;
  if (blocker !== undefined || !checklist) {
    throw new AppError('conflict', 'The file cannot be approved yet', {
      issues: [{ path: 'file', message: blocker ?? 'no_checklist' }],
      logContext: { studentId: student.id },
    });
  }
  const approval = await db.fileApproval.create({
    data: {
      orgId: actor.orgId,
      studentId: student.id,
      checklistId: checklist.id,
      checklistGeneration: checklist.generation,
      approvedByMemberId: work.memberId,
      approvedAt: work.now,
    },
    select: { id: true },
  });
  await refreshFileReviewState(work, student.id);
  return { studentId: student.id, approvalId: approval.id };
}

/**
 * Withdraws the file approval by hand, with a reason. The route writes `file.revoke`.
 *
 * @throws AppError not_found outside scope or when the file is not approved; invalid_input for forbidden wording
 */
export async function revokeFileApproval(
  work: StaffFileWork,
  request: { studentId: string; reason: string },
): Promise<{ studentId: string; approvalId: string }> {
  assertPermittedWording(request.reason, 'body.reason');
  const student = await loadVisibleFile(work, request.studentId);
  const active = await findActiveApproval(work.db, student.id);
  if (!active) throw notFound('File approval', { studentId: student.id });
  await work.db.fileApproval.update({
    where: { id: active.id },
    data: {
      revokedAt: work.now,
      revokeCause: 'manual',
      revokedByMemberId: work.memberId,
      revokeReason: request.reason,
    },
    select: { id: true },
  });
  await refreshFileReviewState(work, student.id);
  return { studentId: student.id, approvalId: active.id };
}

/**
 * The queue lists the longest wait first: by the time the file entered its
 * state, then ID. The cursor carries both: `<ms>.<id>`.
 */
const CURSOR_SEPARATOR = '.';
const DECIMAL = 10;

function encodeQueueCursor(at: Date, id: string): string {
  return `${at.getTime().toString(DECIMAL)}${CURSOR_SEPARATOR}${id}`;
}

function decodeQueueCursor(cursor: string): { at: Date; id: string } {
  const [time = '', id = '', ...rest] = cursor.split(CURSOR_SEPARATOR);
  const milliseconds = Number.parseInt(time, DECIMAL);
  const valid =
    rest.length === 0 &&
    /^\d+$/.test(time) &&
    Number.isSafeInteger(milliseconds) &&
    ObjectIdSchema.safeParse(id).success;
  if (!valid) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
  return { at: new Date(milliseconds), id };
}

function queueFilter(query: ReviewQueueQuery): StudentWhere {
  return {
    fileReviewState: query.state ?? { in: [...QUEUED_FILE_REVIEW_STATES] },
    ...(query.branchId === undefined ? {} : { branchId: query.branchId }),
    ...(query.documentationOfficerMemberId === undefined
      ? {}
      : { documentationOfficerMemberId: query.documentationOfficerMemberId }),
  };
}

function afterCursor(cursor: { at: Date; id: string }): StudentWhere {
  return {
    OR: [
      { fileReviewStateAt: { gt: cursor.at } },
      { fileReviewStateAt: cursor.at, id: { gt: cursor.id } },
    ],
  };
}

function asQueuedState(value: string | null): ReviewQueueFile['state'] {
  return value === 'ready_for_approval' ? 'ready_for_approval' : 'documents_awaiting_review';
}

/**
 * The review queue: files with documents waiting for a person, and files
 * ready for approval, in the person's scope (a documentation officer sees
 * the files assigned to them), longest wait first.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listReviewQueue(
  work: StaffFileWork,
  query: ReviewQueueQuery,
): Promise<{ items: ReviewQueueFile[]; nextCursor: string | null }> {
  const { db } = work;
  const cursor = query.cursor === undefined ? undefined : decodeQueueCursor(query.cursor);
  const rows = await db.student.findMany({
    where: {
      AND: [
        studentScope(work.actor, work.memberId),
        queueFilter(query),
        ...(cursor ? [afterCursor(cursor)] : []),
      ],
    },
    orderBy: [{ fileReviewStateAt: 'asc' }, { id: 'asc' }],
    take: query.limit + 1,
    select: {
      id: true,
      fullName: true,
      branchId: true,
      stage: true,
      documentationOfficerMemberId: true,
      fileReviewState: true,
      fileReviewStateAt: true,
    },
  });
  const pageRows = rows.slice(0, query.limit);
  const groups =
    pageRows.length === 0
      ? []
      : await db.checklistItem.groupBy({
          by: ['studentId', 'status'],
          where: { studentId: { in: pageRows.map((row) => row.id) }, inCurrentChecklist: true },
          _count: { _all: true },
        });
  const countOf = (studentId: string, statuses: readonly ChecklistItemStatus[]) =>
    groups
      .filter((group) => group.studentId === studentId && statuses.includes(group.status))
      .reduce((sum, group) => sum + group._count._all, 0);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.documentationOfficerMemberId),
  );
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) => ({
      studentId: row.id,
      fullName: row.fullName,
      branchId: row.branchId,
      stage: row.stage,
      documentationOfficer: memberRef(names, row.documentationOfficerMemberId),
      state: asQueuedState(row.fileReviewState),
      since: (row.fileReviewStateAt ?? work.now).toISOString(),
      counts: {
        awaitingReview: countOf(row.id, ['uploaded', 'in_review']),
        approved: countOf(row.id, ['approved']),
        missing: countOf(row.id, ['missing']),
        returned: countOf(row.id, ['returned']),
      },
    })),
    nextCursor:
      rows.length > query.limit && last?.fileReviewStateAt
        ? encodeQueueCursor(last.fileReviewStateAt, last.id)
        : null,
  };
}
