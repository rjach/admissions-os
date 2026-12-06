import type { CreateTaskBody, Task, TaskListQuery, UpdateTaskBody } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadActiveMember, loadMemberNames, memberRef, type MemberNames } from '../members';
import { loadVisibleLead } from '../leads';
import { loadVisibleStudent } from '../students';
import { decodeTaskCursor, encodeTaskCursor } from './task-cursor';

/** A filter on tasks, as the tenant client takes it. */
export type TaskWhere = NonNullable<
  NonNullable<Parameters<TenantTransaction['task']['findMany']>[0]>['where']
>;

export const TASK_FIELDS = {
  id: true,
  title: true,
  dueAt: true,
  state: true,
  assigneeMemberId: true,
  createdByMemberId: true,
  studentId: true,
  leadId: true,
  completedAt: true,
  createdAt: true,
} as const;

export interface TaskRow {
  id: string;
  title: string;
  dueAt: Date;
  state: Task['state'];
  assigneeMemberId: string;
  createdByMemberId: string;
  studentId: string | null;
  leadId: string | null;
  completedAt: Date | null;
  createdAt: Date;
}

function subjectOf(row: TaskRow): Task['subject'] {
  if (row.studentId !== null) return { type: 'student', id: row.studentId };
  if (row.leadId !== null) return { type: 'lead', id: row.leadId };
  return null;
}

/** The output form of a task. */
export function toTask(row: TaskRow, names: MemberNames): Task {
  return {
    id: row.id,
    title: row.title,
    dueAt: row.dueAt.toISOString(),
    state: row.state,
    assignee: memberRef(names, row.assigneeMemberId),
    createdBy: memberRef(names, row.createdByMemberId),
    subject: subjectOf(row),
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Loads the names for a list of tasks in one query. */
export function loadTaskPeople(db: TenantTransaction, rows: readonly TaskRow[]) {
  return loadMemberNames(
    db,
    rows.flatMap((row) => [row.assigneeMemberId, row.createdByMemberId]),
  );
}

async function assertMaySeeAssigneesTasks(
  db: TenantTransaction,
  actor: Actor,
  assigneeMemberId: string,
): Promise<void> {
  if (actor.role === 'owner') return;
  if (actor.role === 'branch_manager') {
    const member = await db.membership.findUnique({
      where: { id: assigneeMemberId },
      select: { branchIds: true },
    });
    if (member?.branchIds.some((branchId) => actor.branchIds.includes(branchId))) return;
  }
  throw new AppError('forbidden', 'You can only see your own tasks and your team’s');
}

async function subjectWhere(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: TaskListQuery,
): Promise<TaskWhere> {
  if (query.studentId !== undefined) {
    const student = await loadVisibleStudent(db, actor, actorMemberId, query.studentId);
    return { studentId: student.id };
  }
  if (query.leadId !== undefined) {
    const lead = await loadVisibleLead(db, actor, actorMemberId, query.leadId);
    return { leadId: lead.id };
  }
  const assignee = query.assigneeMemberId ?? actorMemberId;
  if (assignee !== actorMemberId) await assertMaySeeAssigneesTasks(db, actor, assignee);
  return { assigneeMemberId: assignee };
}

/**
 * One page of tasks, soonest due first: about a student or lead the person
 * may see, or assigned to them, or (for managers) to someone on their team.
 *
 * @throws AppError not_found for a student or lead outside scope; forbidden for
 *   another person's tasks without the standing to see them; invalid_input for a bad cursor
 */
export async function listTasks(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: TaskListQuery,
): Promise<{ items: Task[]; nextCursor: string | null }> {
  const cursor = query.cursor === undefined ? null : decodeTaskCursor(query.cursor);
  const about = await subjectWhere(db, actor, actorMemberId, query);
  const after: TaskWhere = cursor
    ? {
        OR: [{ dueAt: { gt: cursor.dueAt } }, { dueAt: cursor.dueAt, id: { gt: cursor.id } }],
      }
    : {};
  const rows = await db.task.findMany({
    where: { AND: [about, query.state ? { state: query.state } : {}, after] },
    orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    take: query.limit + 1,
    select: TASK_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const names = await loadTaskPeople(db, pageRows);
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) => toTask(row, names)),
    nextCursor: rows.length > query.limit && last ? encodeTaskCursor(last) : null,
  };
}

/**
 * Creates a task, the creator's own unless it names an assignee. A task about
 * a student or a lead needs the creator to be able to see that record.
 *
 * @throws AppError not_found for a record outside scope or an inactive assignee
 */
export async function createTask(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  body: CreateTaskBody,
): Promise<{ taskId: string }> {
  let branchId: string | null = null;
  if (body.studentId !== undefined) {
    branchId = (await loadVisibleStudent(db, actor, actorMemberId, body.studentId)).branchId;
  }
  if (body.leadId !== undefined) {
    branchId = (await loadVisibleLead(db, actor, actorMemberId, body.leadId)).branchId;
  }
  const assignee = await loadActiveMember(db, body.assigneeMemberId ?? actorMemberId);
  const task = await db.task.create({
    data: {
      orgId: actor.orgId,
      title: body.title,
      dueAt: new Date(body.dueAt),
      state: 'open',
      assigneeMemberId: assignee.id,
      createdByMemberId: actorMemberId,
      studentId: body.studentId ?? null,
      leadId: body.leadId ?? null,
      branchId,
      completedAt: null,
      completedByMemberId: null,
    },
    select: { id: true },
  });
  return { taskId: task.id };
}

/**
 * Loads a task the person may change: their own, one they created, any for
 * the owner, or one about a record in a branch manager's branches.
 *
 * @throws AppError not_found otherwise
 */
async function loadActionableTask(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  taskId: string,
) {
  const task = await db.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      state: true,
      assigneeMemberId: true,
      createdByMemberId: true,
      branchId: true,
    },
  });
  if (!task) throw notFound('Task', { taskId });
  const mayAct =
    actor.role === 'owner' ||
    task.assigneeMemberId === actorMemberId ||
    task.createdByMemberId === actorMemberId ||
    (actor.role === 'branch_manager' &&
      task.branchId !== null &&
      actor.branchIds.includes(task.branchId));
  if (!mayAct) throw notFound('Task', { taskId });
  return task;
}

/**
 * Changes an open task's title, due date or assignee.
 *
 * @throws AppError not_found outside standing or for an inactive assignee; conflict for a done task
 */
export async function updateTask(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { taskId: string; body: UpdateTaskBody },
): Promise<{ taskId: string }> {
  const task = await loadActionableTask(db, actor, actorMemberId, change.taskId);
  if (task.state !== 'open') throw new AppError('conflict', 'Reopen this task to change it');
  const { body } = change;
  if (body.assigneeMemberId !== undefined) await loadActiveMember(db, body.assigneeMemberId);
  await db.task.update({
    where: { id: task.id },
    data: {
      title: body.title,
      dueAt: body.dueAt === undefined ? undefined : new Date(body.dueAt),
      assigneeMemberId: body.assigneeMemberId,
    },
    select: { id: true },
  });
  return { taskId: task.id };
}

/**
 * Marks an open task done, or a done task open again. The write is
 * conditional on the state read, so a double click changes it once.
 *
 * @throws AppError not_found outside standing; conflict when it is already in that state
 */
export async function setTaskDone(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { taskId: string; done: boolean; now: Date },
): Promise<{ taskId: string }> {
  const task = await loadActionableTask(db, actor, actorMemberId, change.taskId);
  const from = change.done ? 'open' : 'done';
  const moved = await db.task.updateMany({
    where: { id: task.id, state: from },
    data: change.done
      ? { state: 'done', completedAt: change.now, completedByMemberId: actorMemberId }
      : { state: 'open', completedAt: null, completedByMemberId: null },
  });
  if (moved.count !== 1) {
    throw new AppError('conflict', change.done ? 'This task is already done' : 'This task is open');
  }
  return { taskId: task.id };
}
