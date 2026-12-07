import {
  canMoveStage,
  FEE_CURRENCY,
  nextStages,
  REFUND_STATUS_MACHINE,
  type DecideRefundBody,
  type PaymentChannel,
  type RecordRefundPaymentBody,
  type Refund,
  type RefundListQuery,
  type RefundReason,
  type RefundStatus,
  type RequestRefundBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { isoDay } from '../providers';
import { assertIdCursor } from '../students';
import {
  feeRecordScope,
  feeStudentRef,
  isFeeStudentVisible,
  loadFeeStudent,
  loadStudentNames,
} from './fee-scope';
import { holdFeeAccount, type FeeWork } from './fee-work';
import { refundableMinor } from './receipts.service';

/**
 * Refunds (Release 1 plan, area 6): requested by finance or a manager with a
 * reason and an amount (at most what was received less refunds already
 * requested, approved or paid); approved or declined by the owner, who may
 * approve their own request; then paid, with the channel, date and reference.
 * Statuses change only through REFUND_STATUS_MACHINE.
 */

export const REFUND_FIELDS = {
  id: true,
  studentId: true,
  invoiceId: true,
  invoiceNumber: true,
  amountMinor: true,
  reasonCategory: true,
  note: true,
  status: true,
  requestedByMemberId: true,
  requestedAt: true,
  decidedByMemberId: true,
  decidedAt: true,
  decisionNote: true,
  paidOn: true,
  channel: true,
  reference: true,
} as const;

export interface RefundRow {
  id: string;
  studentId: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  amountMinor: number;
  reasonCategory: RefundReason;
  note: string | null;
  status: RefundStatus;
  requestedByMemberId: string;
  requestedAt: Date;
  decidedByMemberId: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  paidOn: string | null;
  channel: PaymentChannel | null;
  reference: string | null;
}

/** Member IDs a refund names, for one name lookup per page. */
export function refundMemberIds(rows: readonly RefundRow[]): (string | null)[] {
  return rows.flatMap((row) => [row.requestedByMemberId, row.decidedByMemberId]);
}

export function toRefund(
  row: RefundRow,
  context: { students: ReadonlyMap<string, string>; members: MemberNames; actor: Actor },
): Refund {
  return {
    id: row.id,
    student: feeStudentRef(context.students, row.studentId),
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoiceNumber,
    amountMinor: row.amountMinor,
    currency: FEE_CURRENCY,
    reasonCategory: row.reasonCategory,
    note: row.note,
    status: row.status,
    requestedBy: memberRef(context.members, row.requestedByMemberId),
    requestedAt: row.requestedAt.toISOString(),
    decidedBy: memberRef(context.members, row.decidedByMemberId),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
    payment:
      row.paidOn !== null && row.channel !== null && row.reference !== null
        ? { paidOn: row.paidOn, channel: row.channel, reference: row.reference }
        : null,
    nextStatuses: nextStages(REFUND_STATUS_MACHINE, row.status, context.actor.role),
  };
}

function exceedsRefundable(): AppError {
  return new AppError(
    'conflict',
    'This is more than was received less refunds already requested or paid',
    { issues: [{ path: 'body.amountMinor', message: 'exceeds_refundable' }] },
  );
}

/**
 * Requests a refund for a student in the person's fee scope, optionally
 * against one of their invoices. Capped by what the student paid less
 * refunds not declined, and by the invoice's own receipts when one is named.
 * The student's fee account is held first, so two requests at once cannot
 * both use the same money.
 *
 * @throws AppError not_found for a student or invoice outside scope; conflict above the cap
 */
export async function requestRefund(
  work: FeeWork,
  request: { studentId: string; body: RequestRefundBody },
): Promise<{ refundId: string; studentId: string }> {
  const { db, actor } = work;
  const { body } = request;
  const student = await loadFeeStudent(db, actor, work.memberId, request.studentId);
  const invoice =
    body.invoiceId === undefined
      ? null
      : await db.invoice.findFirst({
          where: { id: body.invoiceId, studentId: student.id },
          select: { id: true, number: true },
        });
  if (body.invoiceId !== undefined && invoice === null) {
    throw notFound('Invoice', { invoiceId: body.invoiceId });
  }
  await holdFeeAccount(work, student.id);
  const ofStudent = await refundableMinor(db, { studentId: student.id });
  if (body.amountMinor > ofStudent.receivedMinor - ofStudent.committedMinor) {
    throw exceedsRefundable();
  }
  if (invoice) {
    const ofInvoice = await refundableMinor(db, { invoiceId: invoice.id });
    if (body.amountMinor > ofInvoice.receivedMinor - ofInvoice.committedMinor) {
      throw exceedsRefundable();
    }
  }
  const created = await db.refund.create({
    data: {
      orgId: actor.orgId,
      studentId: student.id,
      branchId: student.branchId,
      counsellorMemberId: student.counsellorMemberId,
      invoiceId: invoice?.id ?? null,
      invoiceNumber: invoice?.number ?? null,
      amountMinor: body.amountMinor,
      currency: FEE_CURRENCY,
      reasonCategory: body.reasonCategory,
      note: body.note ?? null,
      status: 'requested',
      requestedByMemberId: work.memberId,
      requestedAt: work.now,
    },
    select: { id: true },
  });
  return { refundId: created.id, studentId: student.id };
}

async function loadVisibleRefund(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  refundId: string,
): Promise<{ id: string; studentId: string }> {
  const refund = await db.refund.findUnique({
    where: { id: refundId },
    select: { id: true, studentId: true },
  });
  if (!refund) throw notFound('Refund', { refundId });
  if (!(await isFeeStudentVisible(db, actor, actorMemberId, refund.studentId))) {
    throw notFound('Refund', { refundId });
  }
  return refund;
}

/**
 * Loads a refund for a status change: scope, the fee account held, then the
 * status read under it, and the move checked against the machine.
 *
 * @throws AppError not_found; forbidden for a move the table does not give the role;
 *   conflict when the refund is no longer in a status the move starts from
 */
async function loadForMove(
  work: FeeWork,
  refundId: string,
  to: RefundStatus,
): Promise<{ id: string; studentId: string; status: RefundStatus }> {
  const visible = await loadVisibleRefund(work.db, work.actor, work.memberId, refundId);
  await holdFeeAccount(work, visible.studentId);
  const { status } = await work.db.refund.findUniqueOrThrow({
    where: { id: visible.id },
    select: { status: true },
  });
  if (canMoveStage(REFUND_STATUS_MACHINE, status, to, work.actor.role)) {
    return { ...visible, status };
  }
  const anyRoleMayMove = REFUND_STATUS_MACHINE[status].some((move) => move.to === to);
  if (anyRoleMayMove) {
    throw new AppError('forbidden', 'You do not have permission to do this', {
      logContext: { refundId: visible.id, from: status, to },
    });
  }
  throw new AppError('conflict', 'This refund is not in a status that allows this', {
    issues: [{ path: 'refund_status', message: status }],
    logContext: { refundId: visible.id },
  });
}

/**
 * Approves or declines a requested refund. The owner may decide their own
 * request (Release 1 plan, area 6). A decline needs a note (schema).
 *
 * @throws AppError not_found; forbidden; conflict unless the refund is requested
 */
export async function decideRefund(
  work: FeeWork,
  request: { refundId: string; body: DecideRefundBody },
): Promise<{ refundId: string; studentId: string }> {
  const refund = await loadForMove(work, request.refundId, request.body.decision);
  await work.db.refund.update({
    where: { id: refund.id },
    data: {
      status: request.body.decision,
      decidedByMemberId: work.memberId,
      decidedAt: work.now,
      decisionNote: request.body.note ?? null,
    },
    select: { id: true },
  });
  return { refundId: refund.id, studentId: refund.studentId };
}

/**
 * Records that an approved refund was paid: date, channel and reference.
 *
 * @throws AppError not_found; forbidden; conflict unless the refund is approved;
 *   invalid_input for a payment date in the future
 */
export async function recordRefundPayment(
  work: FeeWork,
  request: { refundId: string; body: RecordRefundPaymentBody },
): Promise<{ refundId: string; studentId: string }> {
  const { body } = request;
  if (body.paidOn > isoDay(work.now)) {
    throw new AppError('invalid_input', 'A date cannot be in the future', {
      issues: [{ path: 'body.paidOn', message: 'Expected a date on or before today' }],
    });
  }
  const refund = await loadForMove(work, request.refundId, 'paid');
  await work.db.refund.update({
    where: { id: refund.id },
    data: {
      status: 'paid',
      paidOn: body.paidOn,
      channel: body.channel,
      reference: body.reference,
      paidRecordedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { refundId: refund.id, studentId: refund.studentId };
}

/**
 * One page of refunds the person may see, newest first, by status.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listRefunds(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: RefundListQuery,
): Promise<{ items: Refund[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows = await db.refund.findMany({
    where: {
      AND: [
        feeRecordScope(actor, actorMemberId),
        query.status === undefined ? {} : { status: query.status },
        query.cursor ? { id: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: REFUND_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const students = await loadStudentNames(
    db,
    pageRows.map((row) => row.studentId),
  );
  const members = await loadMemberNames(db, refundMemberIds(pageRows));
  return {
    items: pageRows.map((row) => toRefund(row, { students, members, actor })),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
