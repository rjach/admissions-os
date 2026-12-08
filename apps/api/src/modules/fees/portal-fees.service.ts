import {
  MAX_STUDENT_FEE_RECORDS,
  outstandingMinor,
  type PortalInvoice,
  type PortalReceipt,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { SCHEDULE_ITEM_FIELDS } from './schedule.service';

/**
 * A student's own invoices, receipts and the active fee schedule, for the
 * student portal. The caller passes the student from the portal session.
 * No override reasons, void reasons or colleague names: only what the student
 * was charged, what they paid and what is left.
 */

/** Active schedule items shown to a student. The schedule is the consultancy's short price list. */
const MAX_SCHEDULE_ITEMS = 200;

const PORTAL_INVOICE_FIELDS = {
  id: true,
  number: true,
  issuedAt: true,
  lines: { select: { name: true, amountMinor: true, vatMinor: true } },
  subtotalMinor: true,
  vatMinor: true,
  totalMinor: true,
  receivedMinor: true,
  paymentStatus: true,
} as const;

const PORTAL_RECEIPT_FIELDS = {
  id: true,
  number: true,
  invoiceNumber: true,
  paidOn: true,
  amountMinor: true,
  channel: true,
  bankReference: true,
  state: true,
} as const;

interface PortalInvoiceRow {
  id: string;
  number: string;
  issuedAt: Date;
  lines: { name: string; amountMinor: number; vatMinor: number }[];
  subtotalMinor: number;
  vatMinor: number;
  totalMinor: number;
  receivedMinor: number;
  paymentStatus: PortalInvoice['paymentStatus'];
}

function toPortalInvoice(row: PortalInvoiceRow): PortalInvoice {
  return {
    id: row.id,
    number: row.number,
    issuedAt: row.issuedAt.toISOString(),
    lines: row.lines.map((line) => ({
      name: line.name,
      amountMinor: line.amountMinor,
      vatMinor: line.vatMinor,
      totalMinor: line.amountMinor + line.vatMinor,
    })),
    subtotalMinor: row.subtotalMinor,
    vatMinor: row.vatMinor,
    totalMinor: row.totalMinor,
    receivedMinor: row.receivedMinor,
    outstandingMinor:
      row.paymentStatus === 'void' ? 0 : outstandingMinor(row.totalMinor, row.receivedMinor),
    paymentStatus: row.paymentStatus,
  };
}

/**
 * The student's invoices and receipts, newest first, each list capped at
 * MAX_STUDENT_FEE_RECORDS as on the staff Fees tab.
 *
 * @param studentId - From the portal session
 * @returns The lists and whether either was cut
 */
export async function readOwnFeeRecords(
  db: TenantTransaction,
  studentId: string,
): Promise<{ invoices: PortalInvoice[]; receipts: PortalReceipt[]; truncated: boolean }> {
  const page = {
    where: { studentId },
    orderBy: { id: 'desc' as const },
    take: MAX_STUDENT_FEE_RECORDS + 1,
  };
  const invoices: PortalInvoiceRow[] = await db.invoice.findMany({
    ...page,
    select: PORTAL_INVOICE_FIELDS,
  });
  const receipts = await db.receipt.findMany({ ...page, select: PORTAL_RECEIPT_FIELDS });
  return {
    invoices: invoices.slice(0, MAX_STUDENT_FEE_RECORDS).map(toPortalInvoice),
    receipts: receipts.slice(0, MAX_STUDENT_FEE_RECORDS).map((row) => ({
      id: row.id,
      number: row.number,
      invoiceNumber: row.invoiceNumber,
      paidOn: row.paidOn,
      amountMinor: row.amountMinor,
      channel: row.channel,
      reference: row.bankReference,
      state: row.state,
    })),
    truncated:
      invoices.length > MAX_STUDENT_FEE_RECORDS || receipts.length > MAX_STUDENT_FEE_RECORDS,
  };
}

/**
 * The consultancy's active fee schedule, oldest first, as a student reads it.
 */
export async function readActiveSchedule(db: TenantTransaction) {
  const rows = await db.feeScheduleItem.findMany({
    where: { OR: [{ archivedAt: { isSet: false } }, { archivedAt: null }] },
    orderBy: { id: 'asc' },
    take: MAX_SCHEDULE_ITEMS,
    select: SCHEDULE_ITEM_FIELDS,
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    amountMinor: row.amountMinor,
    vatApplies: row.vatApplies,
  }));
}

/**
 * Whether the student has an invoice with money still to pay, and how many.
 *
 * @param studentId - From the portal session
 */
export async function countInvoicesOutstanding(
  db: TenantTransaction,
  studentId: string,
): Promise<number> {
  const rows = await db.invoice.findMany({
    where: { studentId, paymentStatus: { in: ['unpaid', 'part_paid'] } },
    take: MAX_STUDENT_FEE_RECORDS,
    select: { totalMinor: true, receivedMinor: true },
  });
  return rows.filter((row) => outstandingMinor(row.totalMinor, row.receivedMinor) > 0).length;
}
