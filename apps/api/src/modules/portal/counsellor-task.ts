import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';

/**
 * Tasks the portal gives the student's counsellor when the student does
 * something a person must follow up. Titles are fixed text: nothing the
 * student wrote and no personal data goes into a task.
 */

/** When a portal task falls due: one day after the student acted. */
const COUNSELLOR_TASK_DUE_MS = 24 * 60 * 60 * 1000;

/** The student as the task needs it, loaded through the tenant client. */
export interface TaskStudent {
  id: string;
  branchId: string;
  counsellorMemberId: string | null;
}

/**
 * Gives the student's counsellor one open task with this title. An open task
 * with the same title already standing for this student and counsellor is
 * kept, not doubled. A student with no active counsellor gets no task: what
 * the student did still shows on the student record.
 *
 * @param title - Fixed text, one of the exported titles
 */
export async function ensureCounsellorTask(
  db: TenantTransaction,
  orgId: string,
  student: TaskStudent,
  title: string,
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
      title,
      createdByMemberId: SYSTEM_ACTOR_ID,
    },
    select: { id: true },
  });
  if (open) return;
  await db.task.create({
    data: {
      orgId,
      title,
      dueAt: new Date(now.getTime() + COUNSELLOR_TASK_DUE_MS),
      state: 'open',
      assigneeMemberId: counsellor.id,
      // Nobody on staff made it: the student's action did. As for the compliance reminders.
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
