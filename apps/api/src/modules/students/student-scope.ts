import type { StudentStage } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';

/** A filter on students, as the tenant client takes it. */
export type StudentWhere = NonNullable<
  NonNullable<Parameters<TenantTransaction['student']['findMany']>[0]>['where']
>;

/** Matches nothing. For roles with no student scope, should one ever pass the permission check. */
const NO_STUDENTS: StudentWhere = { id: { in: [] } };

/**
 * Which students a person may see, on top of the organisation the tenant
 * client already enforces (`docs/02-product-map.md`, Roles):
 *
 * - owner: every student
 * - branch manager: students of their branches
 * - counsellor: students they counsel
 * - documentation officer: files assigned to them
 * - anyone else: none
 *
 * @param actor - The person acting
 * @param actorMemberId - Their membership ID
 * @returns A filter to combine with every student query
 */
export function studentScope(actor: Actor, actorMemberId: string): StudentWhere {
  switch (actor.role) {
    case 'owner':
      return {};
    case 'branch_manager':
      return { branchId: { in: [...actor.branchIds] } };
    case 'counsellor':
      return { counsellorMemberId: actorMemberId };
    case 'documentation_officer':
      return { documentationOfficerMemberId: actorMemberId };
    case 'finance':
    case 'front_desk':
      return NO_STUDENTS;
  }
}

/** The fields every check on a loaded student needs. */
export const STUDENT_CORE_FIELDS = {
  id: true,
  branchId: true,
  stage: true,
  leadId: true,
} as const;

export interface StudentCore {
  id: string;
  branchId: string;
  stage: StudentStage;
  leadId: string | null;
}

/**
 * Loads a student the person may see. A student outside their scope, or in
 * another organisation, is "not found", so an ID reveals nothing.
 *
 * @throws AppError not_found
 */
export async function loadVisibleStudent(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  studentId: string,
): Promise<StudentCore> {
  const student = await db.student.findFirst({
    where: { AND: [{ id: studentId }, studentScope(actor, actorMemberId)] },
    select: STUDENT_CORE_FIELDS,
  });
  if (!student) throw notFound('Student', { studentId });
  return student;
}
