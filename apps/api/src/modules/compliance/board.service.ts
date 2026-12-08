import {
  CLOSED_STUDENT_STAGES,
  complianceDateStatus,
  OPEN_GRIEVANCE_STATUSES,
  OUTSTANDING_INVOICE_FLAG_DAYS,
  utcDateOf,
  type ComplianceDateStatus,
  type ComplianceFlagCode,
} from '@aos/shared';
import { type z } from 'zod';
import type { ComplianceBoardSchema, ComplianceRecordRefSchema } from '@aos/shared';
import { loadMemberNames, membersWithQualificationRecord } from '../members';
import { branchIdScope, OPEN_BRANCH, type ComplianceWork } from './compliance-work';

/**
 * `/compliance`: the daily flags of `docs/03-workflows.md` section 12,
 * computed when the board loads and never stored (Release 1 plan, area 7).
 * Branch managers see the rows of their offices only. Students and
 * grievances are named by ID; labels are invoice numbers and the names of
 * colleagues and offices, which a manager already sees.
 */

type ComplianceBoard = z.infer<typeof ComplianceBoardSchema>;
type RecordRef = z.infer<typeof ComplianceRecordRefSchema>;
type Flag = ComplianceBoard['flags'][number];

/** Records listed under each flag, for links. The count covers them all. */
export const FLAG_SAMPLE_SIZE = 10;
/** Students and offices read per board load. Beyond it a flag says its count is partial. */
export const BOARD_SCAN_LIMIT = 10_000;
const MS_PER_DAY = 86_400_000;

function flag(
  code: ComplianceFlagCode,
  records: RecordRef[],
  count = records.length,
  partial = false,
): Flag {
  return { code, count, partial, records: records.slice(0, FLAG_SAMPLE_SIZE) };
}

/** Active students in scope with no signed agreement. */
async function studentsWithoutAgreement(
  work: ComplianceWork,
  branchScope: ReturnType<typeof branchIdScope>,
): Promise<Flag> {
  const students = await work.db.student.findMany({
    where: {
      stage: { notIn: [...CLOSED_STUDENT_STAGES] },
      ...(branchScope ? { branchId: branchScope } : {}),
    },
    orderBy: { id: 'asc' },
    take: BOARD_SCAN_LIMIT + 1,
    select: { id: true },
  });
  const scanned = students.slice(0, BOARD_SCAN_LIMIT).map((student) => student.id);
  const signed = await work.db.serviceAgreement.findMany({
    where: { studentId: { in: scanned }, status: 'signed' },
    select: { studentId: true },
  });
  const withAgreement = new Set(signed.map((agreement) => agreement.studentId));
  const missing = scanned.filter((id) => !withAgreement.has(id));
  return flag(
    'students_without_signed_agreement',
    missing.map((id) => ({ type: 'student', id, label: null })),
    missing.length,
    students.length > BOARD_SCAN_LIMIT,
  );
}

/** Issued invoices with money outstanding more than 30 days after issue. */
async function overdueInvoices(
  work: ComplianceWork,
  branchScope: ReturnType<typeof branchIdScope>,
): Promise<Flag> {
  const where = {
    paymentStatus: { in: ['unpaid' as const, 'part_paid' as const] },
    issuedAt: { lt: new Date(work.now.getTime() - OUTSTANDING_INVOICE_FLAG_DAYS * MS_PER_DAY) },
    ...(branchScope ? { branchId: branchScope } : {}),
  };
  const [count, sample] = await Promise.all([
    work.db.invoice.count({ where }),
    work.db.invoice.findMany({
      where,
      orderBy: { issuedAt: 'asc' },
      take: FLAG_SAMPLE_SIZE,
      select: { id: true, number: true },
    }),
  ]);
  return flag(
    'invoices_outstanding_over_30_days',
    sample.map((invoice) => ({ type: 'invoice', id: invoice.id, label: invoice.number })),
    count,
  );
}

/** Colleagues who counsel active students in scope and have no degree or training on record. */
async function counsellorsWithoutRecord(
  work: ComplianceWork,
  branchScope: ReturnType<typeof branchIdScope>,
): Promise<Flag> {
  const groups = await work.db.student.groupBy({
    by: ['counsellorMemberId'],
    where: {
      stage: { notIn: [...CLOSED_STUDENT_STAGES] },
      counsellorMemberId: { not: null },
      ...(branchScope ? { branchId: branchScope } : {}),
    },
  });
  const counsellorIds = groups.flatMap((group) =>
    group.counsellorMemberId === null ? [] : [group.counsellorMemberId],
  );
  const withRecord = await membersWithQualificationRecord(work.db, counsellorIds);
  const missing = counsellorIds.filter((id) => !withRecord.has(id));
  const names = await loadMemberNames(work.db, missing.slice(0, FLAG_SAMPLE_SIZE));
  return flag(
    'counsellors_without_qualification',
    missing.map((id) => ({ type: 'member', id, label: names.get(id) ?? null })),
    missing.length,
  );
}

async function openGrievances(
  work: ComplianceWork,
  branchScope: ReturnType<typeof branchIdScope>,
): Promise<Flag> {
  const where = {
    status: { in: [...OPEN_GRIEVANCE_STATUSES] },
    ...(branchScope ? { branchId: branchScope } : {}),
  };
  const [count, sample] = await Promise.all([
    work.db.grievance.count({ where }),
    work.db.grievance.findMany({
      where,
      orderBy: { id: 'asc' },
      take: FLAG_SAMPLE_SIZE,
      select: { id: true },
    }),
  ]);
  return flag(
    'open_grievances',
    sample.map((grievance) => ({ type: 'grievance', id: grievance.id, label: null })),
    count,
  );
}

const STATUS_FLAGS: Record<
  'licence' | 'deposit',
  Partial<Record<ComplianceDateStatus, ComplianceFlagCode>>
> = {
  licence: { missing: 'licence_missing', expiring: 'licence_expiring', expired: 'licence_expired' },
  deposit: { missing: 'deposit_missing', expiring: 'deposit_expiring', expired: 'deposit_expired' },
};

/**
 * The board: flags with counts and the first records, and each office's
 * licence and deposit status.
 *
 * @param work - The request; branch managers see their offices only
 */
export async function readComplianceBoard(work: ComplianceWork): Promise<ComplianceBoard> {
  const today = utcDateOf(work.now);
  const scope = branchIdScope(work.actor);
  const branches = await work.db.branch.findMany({
    where: { AND: [OPEN_BRANCH, scope ? { id: scope } : {}] },
    orderBy: { id: 'asc' },
    take: BOARD_SCAN_LIMIT,
    select: { id: true, name: true },
  });
  const branchIds = branches.map((branch) => branch.id);
  const [licences, deposits, ...flags] = await Promise.all([
    work.db.branchLicence.findMany({
      where: { currentSlot: { in: branchIds } },
      select: { branchId: true, expiresOn: true },
    }),
    work.db.branchDeposit.findMany({
      where: { currentSlot: { in: branchIds } },
      select: { branchId: true, expiresOn: true },
    }),
    studentsWithoutAgreement(work, scope),
    overdueInvoices(work, scope),
    counsellorsWithoutRecord(work, scope),
    openGrievances(work, scope),
  ]);
  const licenceOf = new Map(licences.map((row) => [row.branchId, row]));
  const depositOf = new Map(deposits.map((row) => [row.branchId, row]));
  const rows = branches.map((branch) => {
    const licence = licenceOf.get(branch.id) ?? null;
    const deposit = depositOf.get(branch.id) ?? null;
    return {
      branch,
      licenceStatus: complianceDateStatus(licence, today),
      licenceExpiresOn: licence?.expiresOn ?? null,
      depositStatus: complianceDateStatus(deposit, today),
      depositExpiresOn: deposit?.expiresOn ?? null,
    };
  });
  const officeFlags = (['licence', 'deposit'] as const).flatMap((kind) =>
    (['missing', 'expiring', 'expired'] as const).map((status) => {
      const code = STATUS_FLAGS[kind][status];
      if (!code) throw new Error(`No flag for ${kind} ${status}`);
      const matching = rows.filter((row) => row[`${kind}Status`] === status);
      return flag(
        code,
        matching.map((row) => ({
          type: 'branch' as const,
          id: row.branch.id,
          label: row.branch.name,
        })),
      );
    }),
  );
  return { today, flags: [...flags, ...officeFlags], branches: rows };
}
