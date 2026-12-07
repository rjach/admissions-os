import {
  can,
  FEE_CURRENCY,
  invoiceTotals,
  lineVatMinor,
  MAX_RECEIPTS_ON_INVOICE_VIEW,
  outstandingMinor,
  VAT_RATE_FIGURE_CODE,
  type Invoice,
  type InvoiceLine,
  type InvoiceListItem,
  type InvoiceListQuery,
  type InvoicePaymentStatus,
  type IssueInvoiceBody,
  type VoidBody,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Actor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { recordAudit } from '../../platform/audit/audit';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef } from '../members';
import { assertIdCursor } from '../students';
import {
  feeRecordScope,
  feeStudentRef,
  isFeeStudentVisible,
  loadFeeStudent,
  loadStudentNames,
} from './fee-scope';
import { holdFeeAccount, takeNextNumber, type FeeWork } from './fee-work';
import { loadIssuer } from './issuer';
import { scheduleItemArchived } from './schedule.service';

/**
 * Invoices (Release 1 plan, area 6). Lines come from the schedule; a
 * different amount needs `fee.override` and a reason, stored on the line and
 * audited. VAT is charged only when the organisation has a VAT number, at the
 * `np` pack's rate, rounded half up per line. Numbers come from one
 * continuous series per organisation and are never reused; a void keeps its
 * number.
 */

/** Every organisation is read as `np` in Release 1 (`docs/04-data-model.md`, area 2). */
const SOURCE_PACK_CODE = 'np';

export const INVOICE_LIST_FIELDS = {
  id: true,
  number: true,
  studentId: true,
  issuedAt: true,
  totalMinor: true,
  receivedMinor: true,
  paymentStatus: true,
} as const;

export interface InvoiceListRow {
  id: string;
  number: string;
  studentId: string;
  issuedAt: Date;
  totalMinor: number;
  receivedMinor: number;
  paymentStatus: InvoicePaymentStatus;
}

export function toInvoiceListItem(
  row: InvoiceListRow,
  names: ReadonlyMap<string, string>,
): InvoiceListItem {
  return {
    id: row.id,
    number: row.number,
    student: feeStudentRef(names, row.studentId),
    issuedAt: row.issuedAt.toISOString(),
    totalMinor: row.totalMinor,
    receivedMinor: row.receivedMinor,
    outstandingMinor:
      row.paymentStatus === 'void' ? 0 : outstandingMinor(row.totalMinor, row.receivedMinor),
    currency: FEE_CURRENCY,
    paymentStatus: row.paymentStatus,
  };
}

export interface InvoiceLineRow {
  scheduleItemId: string;
  name: string;
  amountMinor: number;
  vatMinor: number;
  refusalRefundBps: number;
  overrideReason: string | null;
}

export function toInvoiceLine(row: InvoiceLineRow): InvoiceLine {
  return {
    scheduleItemId: row.scheduleItemId,
    name: row.name,
    amountMinor: row.amountMinor,
    vatMinor: row.vatMinor,
    totalMinor: row.amountMinor + row.vatMinor,
    refusalRefundBps: row.refusalRefundBps,
    overrideReason: row.overrideReason,
  };
}

/** The core of an invoice a person may see. */
export interface InvoiceCore {
  id: string;
  studentId: string;
}

/**
 * Loads an invoice whose student is in the person's fee scope. Outside it, or
 * in another organisation, it is "not found".
 *
 * @throws AppError not_found
 */
export async function loadVisibleInvoice(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  invoiceId: string,
): Promise<InvoiceCore> {
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, studentId: true },
  });
  if (!invoice) throw notFound('Invoice', { invoiceId });
  if (!(await isFeeStudentVisible(db, actor, actorMemberId, invoice.studentId))) {
    throw notFound('Invoice', { invoiceId });
  }
  return invoice;
}

// ---------- Issuing ----------

interface ScheduleItemForInvoice {
  id: string;
  name: string;
  amountMinor: number;
  vatApplies: boolean;
  refusalRefundBps: number;
  archivedAt: Date | null;
}

interface DraftLine {
  scheduleItemId: string;
  name: string;
  amountMinor: number;
  vatApplies: boolean;
  refusalRefundBps: number;
  overrideReason: string | null;
}

async function loadScheduleItems(
  db: TenantTransaction,
  lines: IssueInvoiceBody['lines'],
): Promise<ReadonlyMap<string, ScheduleItemForInvoice>> {
  const ids = [...new Set(lines.map((line) => line.scheduleItemId))];
  const rows = await db.feeScheduleItem.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      amountMinor: true,
      vatApplies: true,
      refusalRefundBps: true,
      archivedAt: true,
    },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

function draftLine(
  actor: Actor,
  items: ReadonlyMap<string, ScheduleItemForInvoice>,
  line: IssueInvoiceBody['lines'][number],
  index: number,
): DraftLine {
  const item = items.get(line.scheduleItemId);
  if (!item) throw notFound('Fee schedule item', { scheduleItemId: line.scheduleItemId });
  if (item.archivedAt !== null) throw scheduleItemArchived(item.id);
  const overridden = line.amountMinor !== undefined && line.amountMinor !== item.amountMinor;
  if (overridden && !can(actor.role, 'fee.override')) {
    throw new AppError(
      'forbidden',
      'Only an owner or a branch manager can change a scheduled fee',
      {
        logContext: { scheduleItemId: item.id },
      },
    );
  }
  if (overridden && line.overrideReason === undefined) {
    throw new AppError('invalid_input', 'Say why this fee differs from the schedule', {
      issues: [
        {
          path: `body.lines.${String(index)}.overrideReason`,
          message: 'Required when the amount differs from the schedule',
        },
      ],
    });
  }
  return {
    scheduleItemId: item.id,
    name: item.name,
    amountMinor: overridden ? (line.amountMinor ?? item.amountMinor) : item.amountMinor,
    vatApplies: item.vatApplies,
    refusalRefundBps: item.refusalRefundBps,
    overrideReason: overridden ? (line.overrideReason ?? null) : null,
  };
}

/** Why no VAT rate applies: no VAT number on the profile, or no settled rate in the pack. */
export type VatUnavailableReason = 'no_vat_number' | 'rate_unavailable';

/** The organisation's VAT position as an invoice would use it now. */
export interface VatTerms {
  vatNumber: string | null;
  /** Null unless there is a VAT number and the pack has a settled `rate` figure. */
  rateBasisPoints: number | null;
  packCode: string;
  packVersion: string;
  unavailableReason: VatUnavailableReason | null;
}

/** The refusal for VAT the pack cannot price yet. */
export function vatRateUnavailable(): AppError {
  return new AppError(
    'conflict',
    'The VAT rate is not in the country pack yet, so an invoice with VAT cannot be issued',
    {
      issues: [
        { path: 'vat', message: 'vat_rate_unavailable' },
        { path: 'pack_figure', message: VAT_RATE_FIGURE_CODE },
      ],
    },
  );
}

/**
 * The one place VAT terms are resolved, for issuing an invoice and for the
 * issue dialog's preview, so the two cannot differ: the organisation's VAT
 * number, and the `np` pack's `np.vat.standard_rate` only when it is a
 * settled `rate` figure. A missing figure, or a null value because sources
 * disagree, is `rate_unavailable`, never a guess.
 *
 * @throws Error when the `np` pack is missing (a deployment fault, caught by the pack test)
 */
export async function resolveVatTerms(
  db: TenantTransaction,
  packs: PackLibrary,
): Promise<VatTerms> {
  const pack = packs.countries.get(SOURCE_PACK_CODE);
  if (!pack) throw new Error(`No pack ${SOURCE_PACK_CODE}`);
  const profile = await db.organisationProfile.findFirst({ select: { vatNumber: true } });
  const vatNumber = profile?.vatNumber ?? null;
  const base = { vatNumber, packCode: pack.manifest.code, packVersion: pack.manifest.version };
  if (vatNumber === null) {
    return { ...base, rateBasisPoints: null, unavailableReason: 'no_vat_number' };
  }
  const figure = pack.figures.find((candidate) => candidate.code === VAT_RATE_FIGURE_CODE);
  if (figure?.value?.kind !== 'rate') {
    return { ...base, rateBasisPoints: null, unavailableReason: 'rate_unavailable' };
  }
  return { ...base, rateBasisPoints: figure.value.basis_points, unavailableReason: null };
}

/**
 * VAT for a new invoice: none without the organisation's VAT number or
 * without a line the schedule charges VAT on; otherwise the resolved rate,
 * and a refusal when there is none.
 *
 * @throws AppError conflict (`vat_rate_unavailable`)
 */
async function vatTermsFor(work: FeeWork, chargesVatOnALine: boolean) {
  const terms = await resolveVatTerms(work.db, work.packs);
  if (terms.vatNumber === null || !chargesVatOnALine) {
    return { vatNumber: terms.vatNumber, rate: null };
  }
  if (terms.rateBasisPoints === null) throw vatRateUnavailable();
  return {
    vatNumber: terms.vatNumber,
    rate: {
      basisPoints: terms.rateBasisPoints,
      packCode: terms.packCode,
      packVersion: terms.packVersion,
    },
  };
}

/**
 * Issues an invoice to a student in the person's fee scope, with lines from
 * the schedule. The student's fee account is held and the number taken in
 * the route's transaction. An override writes `invoice.fee_override` in the
 * same transaction, besides the route's `invoice.issue`.
 *
 * @throws AppError not_found for a student outside scope or an unknown schedule item;
 *   conflict for an archived item or an unpriceable VAT rate; forbidden for an override
 *   without `fee.override`; invalid_input for an override without a reason
 */
export async function issueInvoice(
  work: FeeWork,
  body: IssueInvoiceBody,
): Promise<{ invoiceId: string; number: string; studentId: string }> {
  const { db, actor } = work;
  const student = await loadFeeStudent(db, actor, work.memberId, body.studentId);
  const items = await loadScheduleItems(db, body.lines);
  const drafts = body.lines.map((line, index) => draftLine(actor, items, line, index));
  const vat = await vatTermsFor(
    work,
    drafts.some((line) => line.vatApplies),
  );
  const lines = drafts.map((line) => ({
    scheduleItemId: line.scheduleItemId,
    name: line.name,
    amountMinor: line.amountMinor,
    vatMinor:
      vat.rate !== null && line.vatApplies
        ? lineVatMinor(line.amountMinor, vat.rate.basisPoints)
        : 0,
    refusalRefundBps: line.refusalRefundBps,
    overrideReason: line.overrideReason,
  }));
  const totals = invoiceTotals(lines);

  await holdFeeAccount(work, student.id);
  const number = await takeNextNumber(work, 'invoice');
  const created = await db.invoice.create({
    data: {
      orgId: actor.orgId,
      number,
      studentId: student.id,
      branchId: student.branchId,
      counsellorMemberId: student.counsellorMemberId,
      lines,
      ...totals,
      currency: FEE_CURRENCY,
      receivedMinor: 0,
      paymentStatus: totals.totalMinor === 0 ? 'paid' : 'unpaid',
      vatNumber: vat.vatNumber,
      vatRateBps: vat.rate?.basisPoints ?? null,
      vatPackCode: vat.rate?.packCode ?? null,
      vatPackVersion: vat.rate?.packVersion ?? null,
      issuedAt: work.now,
      issuedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  if (lines.some((line) => line.overrideReason !== null)) {
    await recordAudit(db, actor, work.requestId, {
      action: 'invoice.fee_override',
      resourceType: 'invoice',
      resourceId: created.id,
    });
  }
  return { invoiceId: created.id, number, studentId: student.id };
}

// ---------- Voiding ----------

/** The refusal for a change to a void invoice. */
export function invoiceIsVoid(invoiceId: string): AppError {
  return new AppError('conflict', 'This invoice is void', {
    issues: [{ path: 'invoice', message: 'invoice_void' }],
    logContext: { invoiceId },
  });
}

/**
 * Voids an invoice with a reason. Refused while it has live receipts: void
 * those first. The number stays on the void invoice and is never reused.
 *
 * @throws AppError not_found outside scope; conflict for a void invoice or one with receipts
 */
export async function voidInvoice(
  work: FeeWork,
  request: { invoiceId: string; body: VoidBody },
): Promise<{ invoiceId: string; number: string; studentId: string }> {
  const { db } = work;
  const visible = await loadVisibleInvoice(db, work.actor, work.memberId, request.invoiceId);
  await holdFeeAccount(work, visible.studentId);
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: visible.id },
    select: { id: true, number: true, paymentStatus: true, receivedMinor: true },
  });
  if (invoice.paymentStatus === 'void') throw invoiceIsVoid(invoice.id);
  if (invoice.receivedMinor > 0) {
    throw new AppError('conflict', 'This invoice has receipts. Void them first', {
      issues: [{ path: 'invoice', message: 'invoice_has_receipts' }],
      logContext: { invoiceId: invoice.id },
    });
  }
  await db.invoice.update({
    where: { id: invoice.id },
    data: {
      paymentStatus: 'void',
      voidedAt: work.now,
      voidReason: request.body.reason,
      voidedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { invoiceId: invoice.id, number: invoice.number, studentId: visible.studentId };
}

// ---------- Reading ----------

/**
 * One page of invoices the person may see, newest first, by payment status.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listInvoices(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: InvoiceListQuery,
): Promise<{ items: InvoiceListItem[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows = await db.invoice.findMany({
    where: {
      AND: [
        feeRecordScope(actor, actorMemberId),
        query.status === undefined ? {} : { paymentStatus: query.status },
        query.cursor ? { id: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: INVOICE_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const names = await loadStudentNames(
    db,
    pageRows.map((row) => row.studentId),
  );
  return {
    items: pageRows.map((row) => toInvoiceListItem(row, names)),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * One invoice for the printable view: the issuer, the student's name (and
 * nothing else of the student), lines, totals, VAT as issued and its receipts.
 *
 * @throws AppError not_found outside scope or in another organisation
 */
export async function readInvoice(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: Actor,
  actorMemberId: string,
  invoiceId: string,
): Promise<Invoice> {
  const visible = await loadVisibleInvoice(db, actor, actorMemberId, invoiceId);
  const row = await db.invoice.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      ...INVOICE_LIST_FIELDS,
      branchId: true,
      lines: true,
      subtotalMinor: true,
      vatMinor: true,
      vatNumber: true,
      vatRateBps: true,
      vatPackCode: true,
      vatPackVersion: true,
      issuedByMemberId: true,
      voidedAt: true,
      voidReason: true,
      voidedByMemberId: true,
    },
  });
  const receipts = await db.receipt.findMany({
    where: { invoiceId: row.id },
    orderBy: { id: 'asc' },
    take: MAX_RECEIPTS_ON_INVOICE_VIEW,
    select: { id: true, number: true, amountMinor: true, paidOn: true, channel: true, state: true },
  });
  const names = await loadStudentNames(db, [row.studentId]);
  const members = await loadMemberNames(db, [row.issuedByMemberId, row.voidedByMemberId]);
  const issuer = await loadIssuer(db, directory, actor, row);
  return {
    ...toInvoiceListItem(row, names),
    issuer,
    lines: row.lines.map(toInvoiceLine),
    subtotalMinor: row.subtotalMinor,
    vatMinor: row.vatMinor,
    vat:
      row.vatRateBps !== null && row.vatPackCode !== null && row.vatPackVersion !== null
        ? {
            rateBasisPoints: row.vatRateBps,
            packCode: row.vatPackCode,
            packVersion: row.vatPackVersion,
          }
        : null,
    issuedBy: memberRef(members, row.issuedByMemberId),
    void:
      row.voidedAt !== null && row.voidReason !== null
        ? {
            voidedAt: row.voidedAt.toISOString(),
            reason: row.voidReason,
            voidedBy: memberRef(members, row.voidedByMemberId),
          }
        : null,
    receipts,
  };
}
