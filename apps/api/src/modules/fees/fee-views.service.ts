import {
  FEE_CURRENCY,
  MAX_STUDENT_FEE_RECORDS,
  outstandingMinor,
  refusalRefundOwedMinor,
  type FeeApplication,
  type FeeStudent,
  type FeeStudentSearchBody,
  type OwedAfterRefusalItem,
  type PageQuery,
  type StudentFees,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { loadMemberNames } from '../members';
import { assertIdCursor, literalPattern } from '../students';
import { feeRecordScope, feeStudentScope, loadFeeStudent, loadStudentNames } from './fee-scope';
import {
  INVOICE_LIST_FIELDS,
  toInvoiceLine,
  toInvoiceListItem,
  type InvoiceLineRow,
} from './invoices.service';
import { RECEIPT_LIST_FIELDS, toReceiptListItem } from './receipts.service';
import { REFUND_FIELDS, refundMemberIds, toRefund } from './refunds.service';

/**
 * Read views over a student's fees: the Fees tab, the "owed after refusal"
 * list on `/fees`, and the student picker for issuing an invoice. Finance
 * sees the student's name and fee records only.
 */

const REFUSED_STAGE = 'refused';
const LIVE_INVOICE = { paymentStatus: { not: 'void' as const } };

interface InvoiceForRefund {
  studentId: string;
  totalMinor: number;
  receivedMinor: number;
  lines: readonly InvoiceLineRow[];
}

function owedFor(invoices: readonly InvoiceForRefund[], refundsPaidMinor: number): number {
  return refusalRefundOwedMinor(
    invoices.map((invoice) => ({
      totalMinor: invoice.totalMinor,
      receivedMinor: invoice.receivedMinor,
      lines: invoice.lines.map((line) => ({
        totalMinor: line.amountMinor + line.vatMinor,
        refusalRefundBps: line.refusalRefundBps,
      })),
    })),
    refundsPaidMinor,
  );
}

async function paidRefundsOf(db: TenantTransaction, studentId: string): Promise<number> {
  const paid = await db.refund.aggregate({
    where: { studentId, status: 'paid' },
    _sum: { amountMinor: true },
  });
  return paid._sum.amountMinor ?? 0;
}

/**
 * A student's fees for the Fees tab: invoices with what is outstanding,
 * receipts, refunds, totals, and the refund owed after a visa refusal when
 * the student has a refused case. Lists hold the newest
 * MAX_STUDENT_FEE_RECORDS of each kind; totals count every record.
 *
 * @throws AppError not_found for a student outside the person's fee scope
 */
export async function readStudentFees(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  studentId: string,
): Promise<StudentFees> {
  const student = await loadFeeStudent(db, actor, actorMemberId, studentId);
  const page = { where: { studentId: student.id }, orderBy: { id: 'desc' as const } };
  const take = MAX_STUDENT_FEE_RECORDS + 1;
  const invoices = await db.invoice.findMany({
    ...page,
    take,
    select: { ...INVOICE_LIST_FIELDS, lines: true },
  });
  const receipts = await db.receipt.findMany({ ...page, take, select: RECEIPT_LIST_FIELDS });
  const refunds = await db.refund.findMany({ ...page, take, select: REFUND_FIELDS });
  const truncated = [invoices, receipts, refunds].some(
    (rows) => rows.length > MAX_STUDENT_FEE_RECORDS,
  );
  const live = await db.invoice.aggregate({
    where: { studentId: student.id, ...LIVE_INVOICE },
    _sum: { totalMinor: true, receivedMinor: true },
  });
  const refundsPaidMinor = await paidRefundsOf(db, student.id);
  const refused = await db.visaCase.count({
    where: { studentId: student.id, stage: REFUSED_STAGE },
  });
  const applications = await feeApplicationsOf(db, student.id);
  const names = new Map([[student.id, student.fullName]]);
  const members = await loadMemberNames(db, refundMemberIds(refunds));
  const invoicedMinor = live._sum.totalMinor ?? 0;
  const receivedMinor = live._sum.receivedMinor ?? 0;
  const shownInvoices = invoices.slice(0, MAX_STUDENT_FEE_RECORDS);
  return {
    student: { id: student.id, fullName: student.fullName },
    applications,
    invoices: shownInvoices.map((row) => ({
      ...toInvoiceListItem(row, names),
      lines: row.lines.map(toInvoiceLine),
    })),
    receipts: receipts
      .slice(0, MAX_STUDENT_FEE_RECORDS)
      .map((row) => toReceiptListItem(row, names)),
    refunds: refunds
      .slice(0, MAX_STUDENT_FEE_RECORDS)
      .map((row) => toRefund(row, { students: names, members, actor })),
    totals: {
      invoicedMinor,
      receivedMinor,
      outstandingMinor: outstandingMinor(invoicedMinor, receivedMinor),
      refundsPaidMinor,
    },
    refusalRefund:
      refused > 0
        ? {
            owedMinor: owedFor(
              shownInvoices
                .filter((row) => row.paymentStatus !== 'void')
                .map((row) => ({ ...row, studentId: student.id })),
              refundsPaidMinor,
            ),
          }
        : null,
    truncated,
    currency: FEE_CURRENCY,
  };
}

/**
 * The student's applications as the fees page names them, for recording a
 * remittance (QA B-015): provider, course, intake and whether the NOC is
 * issued. The caller has already checked the student is in the person's fee
 * scope, which is the scope remittances use for finance.
 */
async function feeApplicationsOf(
  db: TenantTransaction,
  studentId: string,
): Promise<FeeApplication[]> {
  const rows = await db.application.findMany({
    where: { studentId },
    orderBy: { id: 'desc' },
    take: MAX_STUDENT_FEE_RECORDS,
    select: { id: true, providerId: true, courseName: true, intake: true, nocStatus: true },
  });
  if (rows.length === 0) return [];
  const providers = await db.provider.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.providerId))] } },
    select: { id: true, name: true },
  });
  const providerNames = new Map(providers.map((provider) => [provider.id, provider.name]));
  return rows.map((row) => ({
    id: row.id,
    providerName: providerNames.get(row.providerId) ?? '',
    courseName: row.courseName,
    intake: row.intake,
    nocIssued: row.nocStatus === 'issued',
  }));
}

/** Invoices read per student on one page of the owed list; the Fees tab holds the same cap. */
const INVOICES_PER_STUDENT = MAX_STUDENT_FEE_RECORDS;

/**
 * Students with a refused visa case and a refund still owed, in the person's
 * fee scope (Release 1 plan, area 6). Paged by student over refused cases;
 * students owed nothing are left out, so a page can hold fewer rows than the
 * limit while `nextCursor` is still set.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listOwedAfterRefusal(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: PageQuery,
): Promise<{ items: OwedAfterRefusalItem[]; nextCursor: string | null }> {
  // The cursor is a student ID: the list pages by student, not by case.
  assertIdCursor(query.cursor);
  const cases = await db.visaCase.findMany({
    where: {
      AND: [
        feeRecordScope(actor, actorMemberId),
        { stage: REFUSED_STAGE },
        query.cursor ? { studentId: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { studentId: 'desc' },
    take: query.limit + 1,
    select: { studentId: true },
  });
  const pageCases = cases.slice(0, query.limit);
  const studentIds = [...new Set(pageCases.map((row) => row.studentId))];
  const nextCursor = cases.length > query.limit ? (pageCases.at(-1)?.studentId ?? null) : null;
  if (studentIds.length === 0) return { items: [], nextCursor };

  const invoices = await db.invoice.findMany({
    where: { studentId: { in: studentIds }, ...LIVE_INVOICE },
    orderBy: { id: 'desc' },
    take: studentIds.length * INVOICES_PER_STUDENT,
    select: { studentId: true, totalMinor: true, receivedMinor: true, lines: true },
  });
  const paid = await db.refund.groupBy({
    by: ['studentId'],
    where: { studentId: { in: studentIds }, status: 'paid' },
    _sum: { amountMinor: true },
  });
  const paidBy = new Map(paid.map((row) => [row.studentId, row._sum.amountMinor ?? 0]));
  const names = await loadStudentNames(db, studentIds);
  const items = studentIds
    .map((studentId): OwedAfterRefusalItem => ({
      student: { id: studentId, fullName: names.get(studentId) ?? '' },
      owedMinor: owedFor(
        invoices.filter((invoice) => invoice.studentId === studentId),
        paidBy.get(studentId) ?? 0,
      ),
      currency: FEE_CURRENCY,
    }))
    .filter((item) => item.owedMinor > 0);
  return { items, nextCursor };
}

/**
 * Students in the person's fee scope whose name contains the text, for the
 * issue-invoice picker. Names only. The text is escaped before it reaches
 * MongoDB (`literalPattern`), so it matches only as literal text.
 */
export async function searchFeeStudents(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  body: FeeStudentSearchBody,
): Promise<{ items: FeeStudent[] }> {
  const rows = await db.student.findMany({
    where: {
      AND: [
        feeStudentScope(actor, actorMemberId),
        { fullName: { contains: literalPattern(body.text), mode: 'insensitive' } },
      ],
    },
    orderBy: { id: 'desc' },
    take: body.limit,
    select: { id: true, fullName: true },
  });
  return { items: rows };
}
