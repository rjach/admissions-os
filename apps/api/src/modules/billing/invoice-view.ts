import {
  platformCoveredByPayments,
  platformOutstandingMinor,
  type BillingInvoiceDetail,
  type BillingInvoiceSummary,
  type BillingParty,
  type PlatformBankDetails,
  type PlatformCreditNote,
  type PlatformPayment,
} from '@aos/shared';

/**
 * Our invoices as both the admin portal and the organisation see them. The
 * same rows, read through different clients; one mapping so the two views
 * cannot disagree on an amount.
 */

const DATE_ONLY_LENGTH = 10;

/** `YYYY-MM-DD` of a date stored as midnight UTC. */
export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, DATE_ONLY_LENGTH);
}

const toIso = (date: Date | null): string | null => (date ? date.toISOString() : null);

/** The fields a summary needs. */
export const INVOICE_SUMMARY_FIELDS = {
  id: true,
  status: true,
  number: true,
  fiscalYearLabel: true,
  currency: true,
  periodStart: true,
  periodEnd: true,
  subtotalMinor: true,
  vatMinor: true,
  totalMinor: true,
  creditedMinor: true,
  receivedMinor: true,
  paymentStatus: true,
  issuedAt: true,
} as const;

/** The fields the printable view needs, on top of the summary. */
export const INVOICE_DETAIL_FIELDS = {
  ...INVOICE_SUMMARY_FIELDS,
  lines: true,
  vatRateBasisPoints: true,
  vatPackCode: true,
  vatPackVersion: true,
  seller: true,
  buyer: true,
  sellerBank: true,
  dueOn: true,
  paidAt: true,
} as const;

export const PAYMENT_VIEW_FIELDS = {
  id: true,
  amountMinor: true,
  currency: true,
  receivedOn: true,
  bankReference: true,
  bankName: true,
  recordedAt: true,
} as const;

export const CREDIT_NOTE_VIEW_FIELDS = {
  id: true,
  number: true,
  fiscalYearLabel: true,
  invoiceNumber: true,
  reason: true,
  currency: true,
  subtotalMinor: true,
  vatMinor: true,
  totalMinor: true,
  vatRateBasisPoints: true,
  seller: true,
  buyer: true,
  issuedAt: true,
} as const;

export interface InvoiceSummaryRow {
  id: string;
  status: BillingInvoiceSummary['status'];
  number: string | null;
  fiscalYearLabel: string | null;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  subtotalMinor: number;
  vatMinor: number;
  totalMinor: number;
  creditedMinor: number;
  receivedMinor: number;
  paymentStatus: BillingInvoiceSummary['paymentStatus'];
  issuedAt: Date | null;
}

interface PartyRow {
  name: string;
  panNumber: string | null;
  address: string | null;
}

export interface InvoiceDetailRow extends InvoiceSummaryRow {
  lines: BillingInvoiceDetail['lines'];
  vatRateBasisPoints: number;
  vatPackCode: string;
  vatPackVersion: string;
  seller: PartyRow | null;
  buyer: PartyRow | null;
  sellerBank: PlatformBankDetails | null;
  dueOn: Date | null;
  paidAt: Date | null;
}

export interface PaymentRow {
  id: string;
  amountMinor: number;
  currency: string;
  receivedOn: Date;
  bankReference: string;
  bankName: string;
  recordedAt: Date;
}

export interface CreditNoteRow {
  id: string;
  number: string;
  fiscalYearLabel: string;
  invoiceNumber: string;
  reason: string;
  currency: string;
  subtotalMinor: number;
  vatMinor: number;
  totalMinor: number;
  vatRateBasisPoints: number;
  seller: PartyRow;
  buyer: PartyRow;
  issuedAt: Date;
}

function toParty(row: PartyRow): BillingParty {
  return { name: row.name, panNumber: row.panNumber, address: row.address };
}

/** @returns The summary, with what is still outstanding worked out */
export function toInvoiceSummary(row: InvoiceSummaryRow): BillingInvoiceSummary {
  return {
    id: row.id,
    status: row.status,
    number: row.number,
    fiscalYearLabel: row.fiscalYearLabel,
    currency: row.currency,
    periodStart: toDateOnly(row.periodStart),
    periodEnd: toDateOnly(row.periodEnd),
    subtotalMinor: row.subtotalMinor,
    vatMinor: row.vatMinor,
    totalMinor: row.totalMinor,
    creditedMinor: row.creditedMinor,
    receivedMinor: row.receivedMinor,
    outstandingMinor: platformOutstandingMinor(
      row.totalMinor,
      row.creditedMinor,
      row.receivedMinor,
    ),
    paymentStatus: row.paymentStatus,
    issuedAt: toIso(row.issuedAt),
  };
}

function toPayment(row: PaymentRow): PlatformPayment {
  return {
    id: row.id,
    amountMinor: row.amountMinor,
    currency: row.currency,
    receivedOn: toDateOnly(row.receivedOn),
    bankReference: row.bankReference,
    bankName: row.bankName,
    recordedAt: row.recordedAt.toISOString(),
  };
}

function toCreditNote(row: CreditNoteRow): PlatformCreditNote {
  return {
    id: row.id,
    number: row.number,
    fiscalYearLabel: row.fiscalYearLabel,
    invoiceNumber: row.invoiceNumber,
    reason: row.reason,
    currency: row.currency,
    subtotalMinor: row.subtotalMinor,
    vatMinor: row.vatMinor,
    totalMinor: row.totalMinor,
    vatRateBasisPoints: row.vatRateBasisPoints,
    seller: toParty(row.seller),
    buyer: toParty(row.buyer),
    issuedAt: row.issuedAt.toISOString(),
  };
}

/**
 * The printable invoice: lines, VAT terms, seller and buyer as issued, every
 * payment and credit note.
 */
export function toInvoiceDetail(
  row: InvoiceDetailRow,
  payments: readonly PaymentRow[],
  creditNotes: readonly CreditNoteRow[],
): BillingInvoiceDetail {
  return {
    ...toInvoiceSummary(row),
    lines: row.lines.map((line) => ({ ...line })),
    vatRateBasisPoints: row.vatRateBasisPoints,
    vatPackCode: row.vatPackCode,
    vatPackVersion: row.vatPackVersion,
    seller: row.seller ? toParty(row.seller) : null,
    buyer: row.buyer ? toParty(row.buyer) : null,
    sellerBank: row.sellerBank
      ? {
          bankName: row.sellerBank.bankName,
          accountName: row.sellerBank.accountName,
          accountNumber: row.sellerBank.accountNumber,
          branch: row.sellerBank.branch,
        }
      : null,
    dueOn: row.dueOn ? toDateOnly(row.dueOn) : null,
    paidAt: toIso(row.paidAt),
    coveredByPayments: platformCoveredByPayments(
      row.totalMinor,
      row.creditedMinor,
      row.receivedMinor,
    ),
    payments: payments.map(toPayment),
    creditNotes: creditNotes.map(toCreditNote),
  };
}
