import {
  FEE_CURRENCY,
  outstandingMinor,
  paymentStatusOf,
  REFUND_COMMITTED_STATUSES,
  type PaymentChannel,
  type Receipt,
  type ReceiptListItem,
  type ReceiptListQuery,
  type ReceiptState,
  type RecordReceiptBody,
  type VoidBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef } from '../members';
import { isoDay } from '../providers';
import { assertIdCursor } from '../students';
import { feeRecordScope, feeStudentRef, isFeeStudentVisible, loadStudentNames } from './fee-scope';
import { holdFeeAccount, takeNextNumber, type FeeWork } from './fee-work';
import { invoiceIsVoid, loadVisibleInvoice } from './invoices.service';
import { loadIssuer } from './issuer';

/**
 * Receipts (Release 1 plan, area 6): money paid into the consultancy's
 * account, against an issued invoice, for at most what is outstanding, by a
 * bank or digital channel with its reference. A receipt changes the
 * invoice's received amount in the same transaction.
 */

export const RECEIPT_LIST_FIELDS = {
  id: true,
  number: true,
  invoiceId: true,
  invoiceNumber: true,
  studentId: true,
  amountMinor: true,
  channel: true,
  paidOn: true,
  state: true,
  recordedAt: true,
} as const;

export interface ReceiptListRow {
  id: string;
  number: string;
  invoiceId: string;
  invoiceNumber: string;
  studentId: string;
  amountMinor: number;
  channel: PaymentChannel;
  paidOn: string;
  state: ReceiptState;
  recordedAt: Date;
}

export function toReceiptListItem(
  row: ReceiptListRow,
  names: ReadonlyMap<string, string>,
): ReceiptListItem {
  return {
    id: row.id,
    number: row.number,
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoiceNumber,
    student: feeStudentRef(names, row.studentId),
    amountMinor: row.amountMinor,
    currency: FEE_CURRENCY,
    channel: row.channel,
    paidOn: row.paidOn,
    state: row.state,
    recordedAt: row.recordedAt.toISOString(),
  };
}

function assertNotInFuture(day: string, now: Date, path: string): void {
  // ISO dates of equal length sort as text in date order.
  if (day <= isoDay(now)) return;
  throw new AppError('invalid_input', 'A date cannot be in the future', {
    issues: [{ path, message: 'Expected a date on or before today' }],
  });
}

/**
 * Records a payment against an invoice and issues its receipt number. The
 * student's fee account is held first, so two receipts at once cannot both
 * fit in the same outstanding amount.
 *
 * @throws AppError not_found outside scope; conflict for a void invoice or an amount above
 *   what is outstanding; invalid_input for a payment date in the future
 */
export async function recordReceipt(
  work: FeeWork,
  request: { invoiceId: string; body: RecordReceiptBody },
): Promise<{ receiptId: string; number: string; invoiceId: string }> {
  const { db, actor } = work;
  const { body } = request;
  const visible = await loadVisibleInvoice(db, actor, work.memberId, request.invoiceId);
  assertNotInFuture(body.paidOn, work.now, 'body.paidOn');
  await holdFeeAccount(work, visible.studentId);
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      id: true,
      number: true,
      studentId: true,
      branchId: true,
      counsellorMemberId: true,
      totalMinor: true,
      receivedMinor: true,
      paymentStatus: true,
    },
  });
  if (invoice.paymentStatus === 'void') throw invoiceIsVoid(invoice.id);
  if (body.amountMinor > outstandingMinor(invoice.totalMinor, invoice.receivedMinor)) {
    throw new AppError('conflict', 'This is more than is outstanding on the invoice', {
      issues: [{ path: 'body.amountMinor', message: 'exceeds_outstanding' }],
      logContext: { invoiceId: invoice.id },
    });
  }
  const number = await takeNextNumber(work, 'receipt');
  const created = await db.receipt.create({
    data: {
      orgId: actor.orgId,
      number,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      studentId: invoice.studentId,
      branchId: invoice.branchId,
      counsellorMemberId: invoice.counsellorMemberId,
      amountMinor: body.amountMinor,
      currency: FEE_CURRENCY,
      channel: body.channel,
      paidOn: body.paidOn,
      bankReference: body.bankReference,
      state: 'live',
      recordedByMemberId: work.memberId,
      recordedAt: work.now,
    },
    select: { id: true },
  });
  const receivedMinor = invoice.receivedMinor + body.amountMinor;
  await db.invoice.update({
    where: { id: invoice.id },
    data: { receivedMinor, paymentStatus: paymentStatusOf(invoice.totalMinor, receivedMinor) },
    select: { id: true },
  });
  return { receiptId: created.id, number, invoiceId: invoice.id };
}

interface ReceiptCore {
  id: string;
  studentId: string;
}

async function loadVisibleReceipt(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  receiptId: string,
): Promise<ReceiptCore> {
  const receipt = await db.receipt.findUnique({
    where: { id: receiptId },
    select: { id: true, studentId: true },
  });
  if (!receipt) throw notFound('Receipt', { receiptId });
  if (!(await isFeeStudentVisible(db, actor, actorMemberId, receipt.studentId))) {
    throw notFound('Receipt', { receiptId });
  }
  return receipt;
}

/**
 * Money that can still be refunded: live receipts less refunds requested,
 * approved or paid. For one invoice, or for the student when none is named.
 */
export async function refundableMinor(
  db: TenantTransaction,
  scope: { studentId: string } | { invoiceId: string },
): Promise<{ receivedMinor: number; committedMinor: number }> {
  const received = await db.receipt.aggregate({
    where: { ...scope, state: 'live' },
    _sum: { amountMinor: true },
  });
  const committed = await db.refund.aggregate({
    where: { ...scope, status: { in: [...REFUND_COMMITTED_STATUSES] } },
    _sum: { amountMinor: true },
  });
  return {
    receivedMinor: received._sum.amountMinor ?? 0,
    committedMinor: committed._sum.amountMinor ?? 0,
  };
}

function refundsExceedReceived(receiptId: string): AppError {
  return new AppError(
    'conflict',
    'Refunds already requested or paid need this payment. Decline or settle them first',
    {
      issues: [{ path: 'receipt', message: 'refunds_exceed_received' }],
      logContext: { receiptId },
    },
  );
}

/**
 * Voids a receipt with a reason and takes its amount off the invoice.
 * Refused when refunds requested, approved or paid would then exceed what
 * the student (or that invoice) paid. The number stays on the void receipt.
 *
 * @throws AppError not_found outside scope; conflict for a void receipt or one refunds rely on
 */
export async function voidReceipt(
  work: FeeWork,
  request: { receiptId: string; body: VoidBody },
): Promise<{ receiptId: string; number: string; invoiceId: string }> {
  const { db } = work;
  const visible = await loadVisibleReceipt(db, work.actor, work.memberId, request.receiptId);
  await holdFeeAccount(work, visible.studentId);
  const receipt = await db.receipt.findUniqueOrThrow({
    where: { id: visible.id },
    select: { id: true, number: true, invoiceId: true, amountMinor: true, state: true },
  });
  if (receipt.state === 'void') {
    throw new AppError('conflict', 'This receipt is void', {
      issues: [{ path: 'receipt', message: 'receipt_void' }],
      logContext: { receiptId: receipt.id },
    });
  }
  // Both the student's refunds and those against this invoice must still be covered.
  const ofStudent = await refundableMinor(db, { studentId: visible.studentId });
  const ofInvoice = await refundableMinor(db, { invoiceId: receipt.invoiceId });
  const stillCovered = (totals: { receivedMinor: number; committedMinor: number }) =>
    totals.receivedMinor - receipt.amountMinor >= totals.committedMinor;
  if (!stillCovered(ofStudent) || !stillCovered(ofInvoice)) throw refundsExceedReceived(receipt.id);
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: receipt.invoiceId },
    select: { id: true, totalMinor: true, receivedMinor: true },
  });
  await db.receipt.update({
    where: { id: receipt.id },
    data: {
      state: 'void',
      voidedAt: work.now,
      voidReason: request.body.reason,
      voidedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  const receivedMinor = Math.max(0, invoice.receivedMinor - receipt.amountMinor);
  await db.invoice.update({
    where: { id: invoice.id },
    data: { receivedMinor, paymentStatus: paymentStatusOf(invoice.totalMinor, receivedMinor) },
    select: { id: true },
  });
  return { receiptId: receipt.id, number: receipt.number, invoiceId: receipt.invoiceId };
}

/**
 * One page of receipts the person may see, newest first, live or void.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listReceipts(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: ReceiptListQuery,
): Promise<{ items: ReceiptListItem[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows = await db.receipt.findMany({
    where: {
      AND: [
        feeRecordScope(actor, actorMemberId),
        query.state === undefined ? {} : { state: query.state },
        query.cursor ? { id: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: RECEIPT_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const names = await loadStudentNames(
    db,
    pageRows.map((row) => row.studentId),
  );
  return {
    items: pageRows.map((row) => toReceiptListItem(row, names)),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * One receipt for the printable view: the issuer, the student's name only,
 * the payment, and the VAT number the invoice was issued with.
 *
 * @throws AppError not_found outside scope or in another organisation
 */
export async function readReceipt(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: Actor,
  actorMemberId: string,
  receiptId: string,
): Promise<Receipt> {
  const visible = await loadVisibleReceipt(db, actor, actorMemberId, receiptId);
  const row = await db.receipt.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      ...RECEIPT_LIST_FIELDS,
      branchId: true,
      bankReference: true,
      recordedByMemberId: true,
      voidedAt: true,
      voidReason: true,
      voidedByMemberId: true,
    },
  });
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: row.invoiceId },
    select: { vatNumber: true },
  });
  const names = await loadStudentNames(db, [row.studentId]);
  const members = await loadMemberNames(db, [row.recordedByMemberId, row.voidedByMemberId]);
  const issuer = await loadIssuer(db, directory, actor, {
    branchId: row.branchId,
    vatNumber: invoice.vatNumber,
  });
  return {
    ...toReceiptListItem(row, names),
    issuer,
    bankReference: row.bankReference,
    recordedBy: memberRef(members, row.recordedByMemberId),
    void:
      row.voidedAt !== null && row.voidReason !== null
        ? {
            voidedAt: row.voidedAt.toISOString(),
            reason: row.voidReason,
            voidedBy: memberRef(members, row.voidedByMemberId),
          }
        : null,
  };
}
