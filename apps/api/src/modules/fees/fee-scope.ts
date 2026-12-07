import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import type { StudentWhere } from '../students';

/**
 * Whose fee records a person sees (Release 1 plan, area 6):
 *
 * - owner: every student
 * - branch manager and finance: students of their branches
 * - counsellor: students they counsel (read only; the matrix gives them nothing else)
 * - anyone else: none
 *
 * Finance sees a student's name and fee records only. Nothing here reads
 * the student record beyond the ID, the name and the scope fields.
 */

const NO_RECORDS = { id: { in: [] as string[] } };

/** A filter on the scope copy (`branchId`, `counsellorMemberId`) that fee records and visa cases carry. */
export type FeeRecordScope =
  | Record<string, never>
  | { branchId: { in: string[] } }
  | { counsellorMemberId: string }
  | typeof NO_RECORDS;

/**
 * The scope filter for lists of invoices, receipts, refunds and refused visa
 * cases, read from the copy of the student's scope each record carries.
 *
 * @param actor - The person acting
 * @param actorMemberId - Their membership ID
 */
export function feeRecordScope(actor: Actor, actorMemberId: string): FeeRecordScope {
  switch (actor.role) {
    case 'owner':
      return {};
    case 'branch_manager':
    case 'finance':
      return { branchId: { in: [...actor.branchIds] } };
    case 'counsellor':
      return { counsellorMemberId: actorMemberId };
    case 'documentation_officer':
    case 'front_desk':
      return NO_RECORDS;
  }
}

/** The same scope on the student itself, which decides for a single record. */
export function feeStudentScope(actor: Actor, actorMemberId: string): StudentWhere {
  return feeRecordScope(actor, actorMemberId);
}

export const FEE_STUDENT_FIELDS = {
  id: true,
  fullName: true,
  branchId: true,
  counsellorMemberId: true,
} as const;

/** A student as fee records need one: the name and the scope to copy. */
export interface FeeStudentRow {
  id: string;
  fullName: string;
  branchId: string;
  counsellorMemberId: string | null;
}

/**
 * Loads a student in the person's fee scope. Outside it, or in another
 * organisation, the student is "not found".
 *
 * @throws AppError not_found
 */
export async function loadFeeStudent(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  studentId: string,
): Promise<FeeStudentRow> {
  const student = await db.student.findFirst({
    where: { AND: [{ id: studentId }, feeStudentScope(actor, actorMemberId)] },
    select: FEE_STUDENT_FIELDS,
  });
  if (!student) throw notFound('Student', { studentId });
  return student;
}

/**
 * Whether a student is in the person's fee scope. A single fee record is
 * always checked against the student itself, not the record's copy.
 */
export async function isFeeStudentVisible(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  studentId: string,
): Promise<boolean> {
  const count = await db.student.count({
    where: { AND: [{ id: studentId }, feeStudentScope(actor, actorMemberId)] },
  });
  return count > 0;
}

/**
 * Names of students for fee lists, in one query. Students are never deleted
 * (a minimal record is kept), so every fee record's student is found.
 */
export async function loadStudentNames(
  db: TenantTransaction,
  studentIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const unique = [...new Set(studentIds)];
  if (unique.length === 0) return new Map();
  const rows = await db.student.findMany({
    where: { id: { in: unique } },
    select: { id: true, fullName: true },
  });
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

/**
 * A student as a fee record shows one.
 *
 * @param names - From loadStudentNames
 */
export function feeStudentRef(names: ReadonlyMap<string, string>, studentId: string) {
  return { id: studentId, fullName: names.get(studentId) ?? '' };
}
