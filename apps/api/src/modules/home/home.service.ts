import {
  CONVERTIBLE_LEAD_STAGES,
  MAX_PAGE_SIZE,
  TODAY_LIST_LIMIT,
  type Dashboard,
  type StudentStage,
  type Today,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { LEAD_LIST_FIELDS, leadScope, toLeadListItem } from '../leads';
import { loadMemberNames } from '../members';
import {
  STUDENT_LIST_FIELDS,
  studentScope,
  toStudentListItem,
  type StudentWhere,
} from '../students';
import { loadTaskPeople, TASK_FIELDS, toTask } from '../tasks';

const DAY_MS = 24 * 60 * 60 * 1000;
/** "This week" is the next seven days, so it does not depend on a time zone. */
export const TODAY_WINDOW_DAYS = 7;
/** Files in this stage are waiting on their documentation officer. */
const FILES_STAGE: StudentStage = 'documents';

/**
 * The signed-in person's day (`/today`). Files waiting on them are their
 * assigned students in the documents stage, until the review queue exists.
 * Unread chats arrive with the inbox.
 *
 * @param now - The current time
 */
export async function readToday(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  now: Date,
): Promise<Today> {
  const until = new Date(now.getTime() + TODAY_WINDOW_DAYS * DAY_MS);

  const taskWhere = {
    assigneeMemberId: actorMemberId,
    state: 'open' as const,
    dueAt: { lte: until },
  };
  const taskTotal = await db.task.count({ where: taskWhere });
  const taskRows = await db.task.findMany({
    where: taskWhere,
    orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    take: TODAY_LIST_LIMIT,
    select: TASK_FIELDS,
  });

  const followUpWhere = {
    AND: [
      leadScope(actor, actorMemberId),
      {
        ownerMemberId: actorMemberId,
        stage: { in: [...CONVERTIBLE_LEAD_STAGES] },
        nextActionDueAt: { lte: until },
      },
    ],
  };
  const followUpTotal = await db.lead.count({ where: followUpWhere });
  const followUpRows = await db.lead.findMany({
    where: followUpWhere,
    orderBy: [{ nextActionDueAt: 'asc' }, { id: 'asc' }],
    take: TODAY_LIST_LIMIT,
    select: LEAD_LIST_FIELDS,
  });

  const fileWhere: StudentWhere = {
    AND: [
      studentScope(actor, actorMemberId),
      { documentationOfficerMemberId: actorMemberId, stage: FILES_STAGE },
    ],
  };
  const fileTotal = await db.student.count({ where: fileWhere });
  const fileRows = await db.student.findMany({
    where: fileWhere,
    orderBy: { id: 'asc' },
    take: TODAY_LIST_LIMIT,
    select: STUDENT_LIST_FIELDS,
  });

  const taskNames = await loadTaskPeople(db, taskRows);
  const otherNames = await loadMemberNames(db, [
    ...followUpRows.map((row) => row.ownerMemberId),
    ...fileRows.map((row) => row.counsellorMemberId),
  ]);
  return {
    until: until.toISOString(),
    tasks: { total: taskTotal, items: taskRows.map((row) => toTask(row, taskNames)) },
    followUps: {
      total: followUpTotal,
      items: followUpRows.map((row) => toLeadListItem(row, otherNames)),
    },
    filesWaitingOnMe: {
      total: fileTotal,
      items: fileRows.map((row) => toStudentListItem(row, otherNames)),
    },
  };
}

/**
 * Pipeline counts by branch and stage, for students and leads (`/dashboard`,
 * basic). The owner sees every branch; a branch manager their own. Counts
 * only: no person appears.
 */
export async function readDashboard(db: TenantTransaction, actor: Actor): Promise<Dashboard> {
  const inBranches = { branchId: { in: [...actor.branchIds] } };
  const studentGroups = await db.student.groupBy({
    by: ['branchId', 'stage'],
    where: actor.role === 'owner' ? {} : inBranches,
    _count: { _all: true },
  });
  const leadGroups = await db.lead.groupBy({
    by: ['branchId', 'stage'],
    where: actor.role === 'owner' ? {} : inBranches,
    _count: { _all: true },
  });
  const branches = await db.branch.findMany({
    where: actor.role === 'owner' ? {} : { id: { in: [...actor.branchIds] } },
    orderBy: { id: 'asc' },
    take: MAX_PAGE_SIZE,
    select: { id: true, name: true },
  });
  return {
    branches,
    students: studentGroups.map((group) => ({
      branchId: group.branchId,
      stage: group.stage,
      count: group._count._all,
    })),
    leads: leadGroups.map((group) => ({
      branchId: group.branchId,
      stage: group.stage,
      count: group._count._all,
    })),
  };
}
