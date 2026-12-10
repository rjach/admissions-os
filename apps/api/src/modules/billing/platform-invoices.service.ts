import {
  PLATFORM_CURRENCY,
  platformBranchPriceMinor,
  platformCoveredByPayments,
  platformCreditRoomMinor,
  platformOutstandingMinor,
  platformPaymentStatusAfterPayment,
  pricePlatformLines,
  splitPlatformCredit,
  type BillingParty,
  type DraftPlatformInvoiceBody,
  type IssuePlatformCreditNoteBody,
  type PlatformBankDetails,
  type PlatformLineInput,
  type RecordPlatformPaymentBody,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError, notFound } from '../../platform/errors';
import { dateOnly, planInForce } from '../admin-billing';
import { takeNextPlatformNumber } from './fiscal-years.service';
import { platformVatTerms } from './platform-vat';

/**
 * Our VAT invoices to Nepali consultancies (docs/12-platform-admin.md,
 * "Payments (NPR)"), changed only from the admin portal. A draft lets finance
 * check the lines and totals before a number is used; issuing takes the next
 * number and copies the seller and buyer as printed. An issued invoice is
 * never edited: payments are recorded against it, and corrections are
 * credit notes. The admin pipeline writes the audit events.
 */

const DESCRIPTION_MAX_LENGTH = 200;
const DAY_MS = 24 * 60 * 60_000;
const DATE_ONLY_LENGTH = 10;

/**
 * How this server issues our invoices, from configuration. `approved` records our
 * accountant's sign-off (PLATFORM_INVOICING_APPROVED): until then, in production,
 * no invoice or credit note is issued (founder, 10 December 2026).
 */
export interface PlatformInvoicing {
  approved: boolean;
  /** Our name, PAN and address. Null: issuing is refused. */
  seller: BillingParty | null;
  /** Where the consultancy pays. Null: issuing is refused. */
  bank: PlatformBankDetails | null;
  /** The due date is this many days after the issue day. */
  paymentDays: number;
}

function notApproved(): AppError {
  return new AppError(
    'platform_invoicing_not_approved',
    'Our invoices are not issued from this server until the accountant has signed off the format (PLATFORM_INVOICING_APPROVED)',
  );
}

/** The due date: midnight UTC of the issue day, plus the payment term. */
export function dueDateOf(issuedAt: Date, paymentDays: number): Date {
  const issueDay = new Date(`${issuedAt.toISOString().slice(0, DATE_ONLY_LENGTH)}T00:00:00.000Z`);
  return new Date(issueDay.getTime() + paymentDays * DAY_MS);
}

export interface InvoiceChangeContext {
  staffId: string;
  now: Date;
}

export interface InvoiceChange {
  organisationId: string;
  invoiceId: string;
}

const INVOICE_STATE_FIELDS = {
  id: true,
  orgId: true,
  status: true,
  number: true,
  totalMinor: true,
  vatMinor: true,
  creditedMinor: true,
  receivedMinor: true,
  paymentStatus: true,
  vatRateBasisPoints: true,
  currency: true,
  seller: true,
  buyer: true,
} as const;

async function requireInvoice(db: AdminTransaction, invoiceId: string) {
  const invoice = await db.platformInvoice.findUnique({
    where: { id: invoiceId },
    select: INVOICE_STATE_FIELDS,
  });
  if (!invoice) throw notFound('Invoice', { invoiceId });
  return invoice;
}

function refuse(message: string, path: string, code: string): AppError {
  return new AppError('conflict', message, { issues: [{ path, message: code }] });
}

/** An issued invoice, with the seller and buyer it was issued with. */
async function requireIssued(db: AdminTransaction, invoiceId: string) {
  const invoice = await requireInvoice(db, invoiceId);
  const { seller, buyer, number } = invoice;
  if (invoice.status !== 'issued' || !seller || !buyer || !number) {
    throw refuse('Only an issued invoice can take this', 'status', invoice.status);
  }
  return { ...invoice, seller, buyer, number };
}

const OPEN_BRANCH = { OR: [{ closedAt: { isSet: false } }, { closedAt: null }] };

/** Dates as the invoice prints them, "1 Jan 2027", the same as its date and period. */
const PRINTED_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function printedDate(isoDate: string): string {
  return PRINTED_DATE.format(dateOnly(isoDate));
}

/**
 * The plan line: the plan in force, at its per-branch price (or the custom
 * price, while it lasts), for each open branch.
 */
async function planLineFor(
  db: AdminTransaction,
  subscription: {
    planCode: string;
    pendingPlanCode: string | null;
    nextBillingDate: Date;
    customPriceMinorUnits: number | null;
    customPriceEndsAt: Date | null;
  },
  context: { organisationId: string; periodStart: string; periodEnd: string; now: Date },
): Promise<PlatformLineInput> {
  const plan = await db.plan.findUnique({
    where: { code: planInForce(subscription, context.now) },
    select: { name: true, priceMinorUnits: true, currency: true },
  });
  if (plan?.currency !== PLATFORM_CURRENCY) {
    throw refuse('The plan in force is not priced in NPR', 'plan', 'not_npr');
  }
  const openBranches = await db.branch.count({
    where: { orgId: context.organisationId, ...OPEN_BRANCH },
  });
  if (openBranches === 0) throw refuse('The organisation has no open branch', 'plan', 'no_branch');
  const period = `${printedDate(context.periodStart)} to ${printedDate(context.periodEnd)}`;
  const description = `${plan.name}, per branch, ${period}`;
  return {
    description: description.slice(0, DESCRIPTION_MAX_LENGTH),
    quantity: openBranches,
    unitAmountMinor: platformBranchPriceMinor(
      plan.priceMinorUnits,
      subscription,
      dateOnly(context.periodStart),
    ),
  };
}

/**
 * Drafts an invoice for an organisation on the NPR rail. Nothing is numbered
 * and the organisation sees nothing until it is issued.
 *
 * @throws AppError not_found for the organisation or its subscription;
 *   conflict for the Dodo rail, a plan not in NPR, no open branch, or no VAT rate
 */
export async function draftPlatformInvoice(
  db: AdminTransaction,
  body: DraftPlatformInvoiceBody,
  context: InvoiceChangeContext & { organisationId: string; packs: PackLibrary },
): Promise<InvoiceChange> {
  const { organisationId } = context;
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true },
  });
  if (!organisation) throw notFound('Organisation', { organisationId });
  const subscription = await db.subscription.findFirst({
    where: { orgId: organisationId },
    select: {
      planCode: true,
      pendingPlanCode: true,
      nextBillingDate: true,
      billingRail: true,
      customPriceMinorUnits: true,
      customPriceEndsAt: true,
    },
  });
  if (!subscription) throw notFound('Subscription', { organisationId });
  if (subscription.billingRail !== 'npr') {
    throw refuse('This organisation pays through Dodo, not by NPR invoice', 'billing_rail', 'dodo');
  }
  const vat = platformVatTerms(context.packs);
  const lines: PlatformLineInput[] = [
    ...(body.planLine
      ? [
          await planLineFor(db, subscription, {
            organisationId,
            periodStart: body.periodStart,
            periodEnd: body.periodEnd,
            now: context.now,
          }),
        ]
      : []),
    ...body.lines,
  ];
  const priced = pricePlatformLines(lines, vat.rateBasisPoints);
  const invoice = await db.platformInvoice.create({
    data: {
      orgId: organisationId,
      status: 'draft',
      currency: PLATFORM_CURRENCY,
      periodStart: dateOnly(body.periodStart),
      periodEnd: dateOnly(body.periodEnd),
      lines: priced.lines,
      subtotalMinor: priced.subtotalMinor,
      vatMinor: priced.vatMinor,
      totalMinor: priced.totalMinor,
      vatRateBasisPoints: vat.rateBasisPoints,
      vatPackCode: vat.packCode,
      vatPackVersion: vat.packVersion,
      draftedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  return { organisationId, invoiceId: invoice.id };
}

/** The organisation as the buyer: its legal name (or trading name), VAT number and an office address. */
async function buyerOf(db: AdminTransaction, organisationId: string): Promise<BillingParty> {
  const [organisation, profile, offices] = await Promise.all([
    db.organisation.findUnique({ where: { id: organisationId }, select: { name: true } }),
    db.organisationProfile.findFirst({
      where: { orgId: organisationId },
      select: { legalName: true, vatNumber: true },
    }),
    // The oldest open office stands for the head office: the organisation has no address of its own.
    db.branch.findMany({
      where: { orgId: organisationId, ...OPEN_BRANCH },
      orderBy: { id: 'asc' },
      take: 1,
      select: { address: true },
    }),
  ]);
  if (!organisation) throw notFound('Organisation', { organisationId });
  return {
    name: profile?.legalName ?? organisation.name,
    panNumber: profile?.vatNumber ?? null,
    address: offices[0]?.address ?? null,
  };
}

function bankMissing(): AppError {
  return new AppError(
    'unavailable',
    'Our bank details are not set on this server (PLATFORM_SELLER_BANK_NAME, PLATFORM_SELLER_BANK_ACCOUNT_NAME, PLATFORM_SELLER_BANK_ACCOUNT_NUMBER, PLATFORM_SELLER_BANK_BRANCH), so an invoice cannot be issued',
    { issues: [{ path: 'bank', message: 'bank_details_missing' }] },
  );
}

function sellerMissing(): AppError {
  return new AppError(
    'unavailable',
    'Our seller details are not set on this server (PLATFORM_SELLER_NAME, PLATFORM_SELLER_PAN, PLATFORM_SELLER_ADDRESS), so an invoice cannot be issued',
    { issues: [{ path: 'seller', message: 'seller_details_missing' }] },
  );
}

/**
 * Issues a draft: takes the next invoice number of the current fiscal year
 * and copies the seller, our bank account, the buyer and the due date as
 * printed. The VAT rate must still be the one the draft was priced at, so
 * what finance checked is what is issued.
 *
 * @param context - The time, the staff member, the packs and how this server issues invoices
 * @throws AppError platform_invoicing_not_approved before the accountant's sign-off;
 *   not_found; conflict for a non-draft, a changed VAT rate or no fiscal year;
 *   unavailable when our seller or bank details are not set
 */
export async function issuePlatformInvoice(
  db: AdminTransaction,
  invoiceId: string,
  context: InvoiceChangeContext & { packs: PackLibrary; invoicing: PlatformInvoicing },
): Promise<InvoiceChange> {
  const { invoicing } = context;
  if (!invoicing.approved) throw notApproved();
  const invoice = await requireInvoice(db, invoiceId);
  if (invoice.status !== 'draft') {
    throw refuse('Only a draft can be issued', 'status', invoice.status);
  }
  if (!invoicing.seller) throw sellerMissing();
  if (!invoicing.bank) throw bankMissing();
  const vat = platformVatTerms(context.packs);
  if (vat.rateBasisPoints !== invoice.vatRateBasisPoints) {
    throw refuse(
      'The VAT rate has changed since this draft. Discard it and draft it again',
      'vat',
      'rate_changed',
    );
  }
  const buyer = await buyerOf(db, invoice.orgId);
  const { number, fiscalYearLabel } = await takeNextPlatformNumber(db, 'invoice');
  await db.platformInvoice.update({
    where: { id: invoice.id },
    data: {
      status: 'issued',
      number,
      fiscalYearLabel,
      seller: invoicing.seller,
      sellerBank: invoicing.bank,
      buyer,
      dueOn: dueDateOf(context.now, invoicing.paymentDays),
      vatPackVersion: vat.packVersion,
      issuedByStaffId: context.staffId,
      issuedAt: context.now,
    },
    select: { id: true },
  });
  return { organisationId: invoice.orgId, invoiceId: invoice.id };
}

/**
 * Discards a draft. Issued invoices are never discarded: they take a credit note.
 *
 * @throws AppError not_found; conflict for anything but a draft
 */
export async function discardPlatformInvoice(
  db: AdminTransaction,
  invoiceId: string,
  context: InvoiceChangeContext,
): Promise<InvoiceChange> {
  const invoice = await requireInvoice(db, invoiceId);
  if (invoice.status !== 'draft') {
    throw refuse('Only a draft can be discarded', 'status', invoice.status);
  }
  await db.platformInvoice.update({
    where: { id: invoice.id },
    data: { status: 'discarded', discardedByStaffId: context.staffId, discardedAt: context.now },
    select: { id: true },
  });
  return { organisationId: invoice.orgId, invoiceId: invoice.id };
}

/**
 * Records a bank transfer against an issued invoice: at most what is still
 * outstanding, received today or earlier. Partial payments are allowed.
 *
 * @throws AppError not_found; conflict for an invoice not issued, already paid, or
 *   a payment above what is outstanding; invalid_input for a future date
 */
export async function recordPlatformPayment(
  db: AdminTransaction,
  invoiceId: string,
  body: RecordPlatformPaymentBody,
  context: InvoiceChangeContext,
): Promise<InvoiceChange & { paymentId: string }> {
  const invoice = await requireIssued(db, invoiceId);
  if (invoice.paymentStatus === 'paid') {
    throw refuse('This invoice is already marked paid', 'payment_status', 'paid');
  }
  const receivedOn = dateOnly(body.receivedOn);
  if (receivedOn.getTime() > context.now.getTime()) {
    const message = 'A payment cannot be received in the future';
    throw new AppError('invalid_input', message, {
      issues: [{ path: 'body.receivedOn', message }],
    });
  }
  const outstanding = platformOutstandingMinor(
    invoice.totalMinor,
    invoice.creditedMinor,
    invoice.receivedMinor,
  );
  if (body.amountMinor > outstanding) {
    throw refuse('The payment is more than is outstanding', 'amount', 'exceeds_outstanding');
  }
  const payment = await db.platformPayment.create({
    data: {
      orgId: invoice.orgId,
      invoiceId: invoice.id,
      amountMinor: body.amountMinor,
      currency: invoice.currency,
      receivedOn,
      bankReference: body.bankReference,
      bankName: body.bankName,
      recordedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  const receivedMinor = invoice.receivedMinor + body.amountMinor;
  await db.platformInvoice.update({
    where: { id: invoice.id },
    data: { receivedMinor, paymentStatus: platformPaymentStatusAfterPayment(receivedMinor) },
    select: { id: true },
  });
  return { organisationId: invoice.orgId, invoiceId: invoice.id, paymentId: payment.id };
}

/**
 * Marks an issued invoice paid, once payments cover what is due (its total
 * less credit notes). A named person does this; payments never do it alone.
 *
 * @throws AppError not_found; conflict when already paid or not yet covered
 */
export async function markPlatformInvoicePaid(
  db: AdminTransaction,
  invoiceId: string,
  context: InvoiceChangeContext,
): Promise<InvoiceChange> {
  const invoice = await requireIssued(db, invoiceId);
  if (invoice.paymentStatus === 'paid') {
    throw refuse('This invoice is already marked paid', 'payment_status', 'paid');
  }
  if (
    !platformCoveredByPayments(invoice.totalMinor, invoice.creditedMinor, invoice.receivedMinor)
  ) {
    throw refuse('Payments do not cover what is due yet', 'payment', 'not_covered');
  }
  await db.platformInvoice.update({
    where: { id: invoice.id },
    data: { paymentStatus: 'paid', paidByStaffId: context.staffId, paidAt: context.now },
    select: { id: true },
  });
  return { organisationId: invoice.orgId, invoiceId: invoice.id };
}

/**
 * Issues a credit note against an issued invoice: at most its total less
 * earlier credit notes, paid or not. The amount includes VAT and is split in
 * the invoice's proportion. It takes the next credit note number.
 *
 * @throws AppError platform_invoicing_not_approved before the accountant's sign-off;
 *   not_found; conflict for an invoice not issued, an amount above the room left, or no fiscal year
 */
export async function issuePlatformCreditNote(
  db: AdminTransaction,
  invoiceId: string,
  body: IssuePlatformCreditNoteBody,
  context: InvoiceChangeContext & { invoicing: Pick<PlatformInvoicing, 'approved'> },
): Promise<InvoiceChange & { creditNoteId: string; number: string }> {
  if (!context.invoicing.approved) throw notApproved();
  const invoice = await requireIssued(db, invoiceId);
  if (body.amountMinor > platformCreditRoomMinor(invoice.totalMinor, invoice.creditedMinor)) {
    throw refuse(
      'The credit is more than the invoice total less earlier credit notes',
      'amount',
      'exceeds_credit_room',
    );
  }
  const split = splitPlatformCredit(body.amountMinor, invoice);
  const { number, fiscalYearLabel } = await takeNextPlatformNumber(db, 'credit_note');
  const creditNote = await db.platformCreditNote.create({
    data: {
      orgId: invoice.orgId,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      number,
      fiscalYearLabel,
      reason: body.reason,
      currency: invoice.currency,
      subtotalMinor: split.subtotalMinor,
      vatMinor: split.vatMinor,
      totalMinor: body.amountMinor,
      vatRateBasisPoints: invoice.vatRateBasisPoints,
      seller: invoice.seller,
      buyer: invoice.buyer,
      issuedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  await db.platformInvoice.update({
    where: { id: invoice.id },
    data: { creditedMinor: invoice.creditedMinor + body.amountMinor },
    select: { id: true },
  });
  return {
    organisationId: invoice.orgId,
    invoiceId: invoice.id,
    creditNoteId: creditNote.id,
    number,
  };
}
