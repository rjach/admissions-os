import type { ApplicationStage } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import { studentScope } from '../students';

/** A filter on applications, as the tenant client takes it. */
export type ApplicationWhere = NonNullable<
  NonNullable<Parameters<TenantTransaction['application']['findMany']>[0]>['where']
>;

const NO_APPLICATIONS = { id: { in: [] as string[] } };

/**
 * Which applications a person sees on the board: those of the students they
 * may see (`studentScope`), read from the copy of the student's scope each
 * application carries, so the board is an indexed list.
 *
 * @param actor - The person acting
 * @param actorMemberId - Their membership ID
 * @returns A filter to combine with every board query
 */
export function applicationScope(actor: Actor, actorMemberId: string) {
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
      return NO_APPLICATIONS;
  }
}

export const APPLICATION_CORE_FIELDS = {
  id: true,
  studentId: true,
  providerId: true,
  stage: true,
} as const;

export interface ApplicationCore {
  id: string;
  studentId: string;
  providerId: string;
  stage: ApplicationStage;
}

/**
 * Loads one application the person may see. Scope is checked on the student
 * itself, not on the board's copy, so a single record is always decided by
 * the source. Outside scope or in another organisation it is "not found".
 *
 * @throws AppError not_found
 */
export async function loadVisibleApplication(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  applicationId: string,
): Promise<ApplicationCore> {
  const application = await db.application.findUnique({
    where: { id: applicationId },
    select: APPLICATION_CORE_FIELDS,
  });
  if (!application) throw notFound('Application', { applicationId });
  const visibleStudents = await db.student.count({
    where: { AND: [{ id: application.studentId }, studentScope(actor, actorMemberId)] },
  });
  if (visibleStudents === 0) throw notFound('Application', { applicationId });
  return application;
}
