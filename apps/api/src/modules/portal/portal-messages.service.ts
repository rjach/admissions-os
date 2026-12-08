import type {
  PageQuery,
  PortalMessage,
  PortalMessageDirection,
  StaffPortalMessage,
} from '@aos/shared';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import type { Actor, StudentActor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import { loadMemberNames, memberRef } from '../members';
import { assertIdCursor, loadVisibleStudent } from '../students';

/**
 * Messages between the student and the consultancy (`/help` in the portal,
 * and the student record). A message is never changed except to mark it read
 * by the other side when that side lists it. A new message from the student
 * gives the counsellor one open task to reply; the task title holds no text
 * from the message.
 */

/** The reply task's title. Fixed text: the message itself never goes into a task. */
export const REPLY_TASK_TITLE = 'Reply to a portal message';
/** When a reply task falls due: one day after the message. */
const REPLY_TASK_DUE_MS = 24 * 60 * 60 * 1000;
/** Messages shown on the portal's home page. */
export const HOME_MESSAGE_COUNT = 3;

const MESSAGE_FIELDS = {
  id: true,
  direction: true,
  body: true,
  authorMemberId: true,
  createdAt: true,
  readAt: true,
} as const;

interface MessageRow {
  id: string;
  direction: PortalMessageDirection;
  body: string;
  authorMemberId: string | null;
  createdAt: Date;
  readAt: Date | null;
}

const UNREAD = { OR: [{ readAt: { isSet: false } }, { readAt: null }] };

async function pageOfMessages(
  db: TenantTransaction,
  studentId: string,
  page: PageQuery,
): Promise<{ rows: MessageRow[]; nextCursor: string | null }> {
  assertIdCursor(page.cursor);
  const rows: MessageRow[] = await db.portalMessage.findMany({
    where: { studentId, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: MESSAGE_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  return {
    rows: pageRows,
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * Marks the listed messages from the other side as read. Only those on the
 * page: the rest stay unread until listed.
 */
async function markRead(
  db: TenantTransaction,
  studentId: string,
  rows: readonly MessageRow[],
  fromSide: PortalMessageDirection,
  now: Date,
): Promise<void> {
  const unread = rows.filter((row) => row.direction === fromSide && row.readAt === null);
  if (unread.length === 0) return;
  await db.portalMessage.updateMany({
    where: { id: { in: unread.map((row) => row.id) }, studentId, direction: fromSide, ...UNREAD },
    data: { readAt: now },
  });
}

function toPortalMessage(row: MessageRow, names: ReadonlyMap<string, string>): PortalMessage {
  return {
    id: row.id,
    direction: row.direction,
    body: row.body,
    authorName: row.authorMemberId === null ? null : (names.get(row.authorMemberId) ?? null),
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  };
}

async function authorNames(db: TenantTransaction, rows: readonly MessageRow[]) {
  return loadMemberNames(
    db,
    rows.map((row) => row.authorMemberId),
  );
}

/**
 * The student's conversation, newest first. Messages from staff on the page
 * are marked read; the response shows whether each was unread before.
 *
 * @param studentId - From the portal session
 * @throws AppError invalid_input for a bad cursor
 */
export async function listOwnMessages(
  db: TenantTransaction,
  studentId: string,
  page: PageQuery,
  now: Date,
): Promise<{ items: PortalMessage[]; nextCursor: string | null }> {
  const { rows, nextCursor } = await pageOfMessages(db, studentId, page);
  await markRead(db, studentId, rows, 'from_staff', now);
  const names = await authorNames(db, rows);
  return { items: rows.map((row) => toPortalMessage(row, names)), nextCursor };
}

/**
 * The newest messages from staff and how many are unread, for the portal's home page.
 *
 * @param studentId - From the portal session
 */
export async function readStaffMessageSummary(
  db: TenantTransaction,
  studentId: string,
): Promise<{ unread: number; latest: PortalMessage[] }> {
  const unread = await db.portalMessage.count({
    where: { studentId, direction: 'from_staff', ...UNREAD },
  });
  const rows: MessageRow[] = await db.portalMessage.findMany({
    where: { studentId, direction: 'from_staff' },
    orderBy: { id: 'desc' },
    take: HOME_MESSAGE_COUNT,
    select: MESSAGE_FIELDS,
  });
  const names = await authorNames(db, rows);
  return { unread, latest: rows.map((row) => toPortalMessage(row, names)) };
}

/**
 * Gives the student's counsellor one open task to reply. An open reply task
 * already standing for this student and counsellor is kept, not doubled. A
 * student with no active counsellor gets no task: the message still shows on
 * the student record.
 */
async function ensureReplyTask(
  db: TenantTransaction,
  orgId: string,
  student: { id: string; branchId: string; counsellorMemberId: string | null },
  now: Date,
): Promise<void> {
  if (student.counsellorMemberId === null) return;
  const counsellor = await db.membership.findUnique({
    where: { id: student.counsellorMemberId },
    select: { id: true, status: true },
  });
  if (counsellor?.status !== 'active') return;
  const open = await db.task.findFirst({
    where: {
      studentId: student.id,
      assigneeMemberId: counsellor.id,
      state: 'open',
      title: REPLY_TASK_TITLE,
      createdByMemberId: SYSTEM_ACTOR_ID,
    },
    select: { id: true },
  });
  if (open) return;
  await db.task.create({
    data: {
      orgId,
      title: REPLY_TASK_TITLE,
      dueAt: new Date(now.getTime() + REPLY_TASK_DUE_MS),
      state: 'open',
      assigneeMemberId: counsellor.id,
      // Nobody on staff made it: the student's message did. As for the compliance reminders.
      createdByMemberId: SYSTEM_ACTOR_ID,
      studentId: student.id,
      leadId: null,
      branchId: student.branchId,
      completedAt: null,
      completedByMemberId: null,
    },
    select: { id: true },
  });
}

/**
 * A message from the student to the consultancy, and a reply task for the counsellor.
 *
 * @param student - From the portal session
 * @throws AppError not_found when the student record has gone
 */
export async function sendOwnMessage(
  db: TenantTransaction,
  student: StudentActor,
  body: string,
  now: Date,
): Promise<{ studentId: string; messageId: string }> {
  const record = await db.student.findUnique({
    where: { id: student.studentId },
    select: { id: true, branchId: true, counsellorMemberId: true },
  });
  if (!record) throw notFound('Student', { studentId: student.studentId });
  const message = await db.portalMessage.create({
    data: {
      orgId: student.orgId,
      studentId: record.id,
      direction: 'from_student',
      body,
      authorMemberId: null,
      portalAccountId: student.portalAccountId,
    },
    select: { id: true },
  });
  await ensureReplyTask(db, student.orgId, record, now);
  return { studentId: record.id, messageId: message.id };
}

/**
 * A student's conversation on the student record, newest first. Messages from
 * the student on the page are marked read.
 *
 * @throws AppError not_found outside the person's scope; invalid_input for a bad cursor
 */
export async function listStudentMessages(
  db: TenantTransaction,
  staff: { actor: Actor; memberId: string },
  request: { studentId: string; page: PageQuery },
  now: Date,
): Promise<{ items: StaffPortalMessage[]; nextCursor: string | null }> {
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, request.studentId);
  const { rows, nextCursor } = await pageOfMessages(db, student.id, request.page);
  await markRead(db, student.id, rows, 'from_student', now);
  const names = await authorNames(db, rows);
  return {
    items: rows.map((row) => ({
      id: row.id,
      direction: row.direction,
      body: row.body,
      author: memberRef(names, row.authorMemberId),
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    })),
    nextCursor,
  };
}

/**
 * A colleague's message to the student. It shows on the student's home page and help page.
 *
 * @throws AppError not_found outside the person's scope or organisation
 */
export async function replyToStudent(
  db: TenantTransaction,
  staff: { actor: Actor; memberId: string },
  request: { studentId: string; body: string },
): Promise<{ studentId: string; messageId: string }> {
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, request.studentId);
  const message = await db.portalMessage.create({
    data: {
      orgId: staff.actor.orgId,
      studentId: student.id,
      direction: 'from_staff',
      body: request.body,
      authorMemberId: staff.memberId,
      portalAccountId: null,
    },
    select: { id: true },
  });
  return { studentId: student.id, messageId: message.id };
}

/** Messages in the student's own data export: the newest this many. */
export const MAX_EXPORTED_MESSAGES = 500;

/**
 * The student's conversation for their own data export, newest first. Marks nothing read.
 *
 * @param studentId - From the portal session
 */
export async function listOwnMessagesForExport(
  db: TenantTransaction,
  studentId: string,
): Promise<{ items: PortalMessage[]; truncated: boolean }> {
  const rows: MessageRow[] = await db.portalMessage.findMany({
    where: { studentId },
    orderBy: { id: 'desc' },
    take: MAX_EXPORTED_MESSAGES + 1,
    select: MESSAGE_FIELDS,
  });
  const shown = rows.slice(0, MAX_EXPORTED_MESSAGES);
  const names = await authorNames(db, shown);
  return {
    items: shown.map((row) => toPortalMessage(row, names)),
    truncated: rows.length > MAX_EXPORTED_MESSAGES,
  };
}
