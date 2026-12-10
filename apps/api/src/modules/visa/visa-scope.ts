import type { VisaStage } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import { studentScope } from '../students';

/** A filter on visa cases, as the tenant client takes it. */
export type VisaCaseWhere = NonNullable<
  NonNullable<Parameters<TenantTransaction['visaCase']['findMany']>[0]>['where']
>;

const NO_VISA_CASES = { id: { in: [] as string[] } };

/**
 * Which visa cases a person sees on the board: those of the students they
 * may see (`studentScope`), read from the copy of the student's scope each
 * case carries, so the board is an indexed list.
 *
 * @param actor - The person acting
 * @param actorMemberId - Their membership ID
 * @returns A filter to combine with every board query
 */
export function visaCaseScope(actor: Actor, actorMemberId: string) {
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
      return NO_VISA_CASES;
  }
}

export const VISA_CASE_CORE_FIELDS = {
  id: true,
  studentId: true,
  applicationId: true,
  stage: true,
  counsellorMemberId: true,
  documentationOfficerMemberId: true,
} as const;

export interface VisaCaseCore {
  id: string;
  studentId: string;
  applicationId: string;
  stage: VisaStage;
  counsellorMemberId: string | null;
  documentationOfficerMemberId: string | null;
}

/**
 * Loads one visa case the person may see. Scope is checked on the student
 * itself, not on the board's copy, so a single record is always decided by
 * the source. Outside scope or in another organisation it is "not found".
 *
 * @throws AppError not_found
 */
export async function loadVisibleVisaCase(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  visaCaseId: string,
): Promise<VisaCaseCore> {
  const visaCase = await db.visaCase.findUnique({
    where: { id: visaCaseId },
    select: VISA_CASE_CORE_FIELDS,
  });
  if (!visaCase) throw notFound('Visa case', { visaCaseId });
  const visibleStudents = await db.student.count({
    where: { AND: [{ id: visaCase.studentId }, studentScope(actor, actorMemberId)] },
  });
  if (visibleStudents === 0) throw notFound('Visa case', { visaCaseId });
  return visaCase;
}
