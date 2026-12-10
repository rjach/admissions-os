import type { TenantTransaction } from '../../platform/db/database';

/**
 * The student fields an application and a visa case copy so their boards can
 * filter by role scope on an index. Invoices, receipts and refunds copy the
 * branch and the counsellor for the fee lists.
 */
export interface ApplicationScopeChange {
  branchId?: string | undefined;
  counsellorMemberId?: string | null | undefined;
  documentationOfficerMemberId?: string | null | undefined;
}

/**
 * Keeps the scope copy on a student's applications, visa cases and fee records in step
 * with the student, in the same transaction as the student's change. Without
 * it a counsellor would keep seeing, on a board, records of a student moved
 * away from them. A field left undefined is not changed.
 *
 * @param studentId - A student already loaded through the tenant client
 * @param change - The new values
 */
export async function copyScopeToApplications(
  db: TenantTransaction,
  studentId: string,
  change: ApplicationScopeChange,
): Promise<void> {
  const { branchId, counsellorMemberId, documentationOfficerMemberId } = change;
  if (
    branchId === undefined &&
    counsellorMemberId === undefined &&
    documentationOfficerMemberId === undefined
  ) {
    return;
  }
  const data = { branchId, counsellorMemberId, documentationOfficerMemberId };
  await db.application.updateMany({ where: { studentId }, data });
  await db.visaCase.updateMany({ where: { studentId }, data });
  // Fee records copy the branch and the counsellor only (Release 1, area 6).
  if (branchId === undefined && counsellorMemberId === undefined) return;
  const feeData = { branchId, counsellorMemberId };
  await db.invoice.updateMany({ where: { studentId }, data: feeData });
  await db.receipt.updateMany({ where: { studentId }, data: feeData });
  await db.refund.updateMany({ where: { studentId }, data: feeData });
}
