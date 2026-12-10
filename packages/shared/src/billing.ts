import * as z from 'zod/mini';
import {
  BILLING_RAILS,
  PLAN_CHANGE_EFFECTS,
  PLAN_CHANGE_KINDS,
  PLAN_INTERVALS,
  ReasonSchema,
  SubscriptionSchema,
} from './admin';
import { lineVatMinor } from './fees';
import { ObjectIdSchema } from './ids';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './pagination';
import { DateOnlySchema } from './records';

/**
 * Our billing of consultancies (Release 1, area 11; docs/12-platform-admin.md,
 * "Payments (NPR)"): VAT invoices in NPR, bank transfers recorded against
 * them, credit notes, and the Dodo rail's mirror. Not the consultancy's own
 * fees to students, which are `fees.ts`.
 *
 * Money is integer paisa. VAT is integer basis points, rounded half up per
 * line, as on the consultancy's own invoices (`lineVatMinor`).
 */

export const PLATFORM_CURRENCY = 'NPR';

/** A draft has no number and is never shown to the organisation. Issued invoices are never edited. */
export const PLATFORM_INVOICE_STATUSES = ['draft', 'issued', 'discarded'] as const;
export type PlatformInvoiceStatus = (typeof PLATFORM_INVOICE_STATUSES)[number];

/** `paid` is set only when a person at Admissions OS marks it, once payments cover what is due. */
export const PLATFORM_PAYMENT_STATUSES = ['unpaid', 'part_paid', 'paid'] as const;
export type PlatformPaymentStatus = (typeof PLATFORM_PAYMENT_STATUSES)[number];

export const PLATFORM_SERIES_KINDS = ['invoice', 'credit_note'] as const;
export type PlatformSeriesKind = (typeof PLATFORM_SERIES_KINDS)[number];

/** Dodo's subscription statuses (docs.dodopayments.com, Get Subscription, read 10 December 2026). */
export const DODO_SUBSCRIPTION_STATUSES = [
  'pending',
  'active',
  'on_hold',
  'paused',
  'cancelled',
  'failed',
  'expired',
  'past_due',
] as const;
export type DodoSubscriptionStatus = (typeof DODO_SUBSCRIPTION_STATUSES)[number];

/** Why the plan Dodo bills differs from ours. */
export const DODO_MISMATCH_REASONS = ['plan', 'price'] as const;
export type DodoMismatchReason = (typeof DODO_MISMATCH_REASONS)[number];

// ---------- Fiscal years and numbers ----------

const FISCAL_YEAR_PATTERN = /^(\d{4})\/(\d{2})$/;
const CENTURY = 100;
const FIRST_YEAR_DIGITS = 4;

/**
 * Whether a label is a Nepali fiscal year as written, `2083/84`: a year and
 * the last two digits of the next one. Entered by hand: there is no sourced
 * BS calendar to compute it from (Release 1 plan, area 11).
 */
export function isFiscalYearLabel(value: string): boolean {
  const match = FISCAL_YEAR_PATTERN.exec(value);
  if (!match) return false;
  const first = Number(match[1]);
  const second = Number(match[2]);
  return (first + 1) % CENTURY === second;
}

/**
 * The fiscal year after a label: `2083/84` gives `2084/85`.
 *
 * @returns The next label, or null when the value is not a fiscal year label
 */
export function nextFiscalYearLabel(label: string): string | null {
  if (!isFiscalYearLabel(label)) return null;
  const first = Number(label.slice(0, FIRST_YEAR_DIGITS)) + 1;
  const second = String((first + 1) % CENTURY).padStart(2, '0');
  return `${String(first)}/${second}`;
}

export const FiscalYearLabelSchema = z
  .string()
  .check(z.refine(isFiscalYearLabel, 'Expected a fiscal year such as 2083/84'));

const NUMBER_PREFIX: Record<PlatformSeriesKind, string> = {
  invoice: 'AOS-',
  credit_note: 'AOS-CN-',
};
const NUMBER_DIGITS = 6;

/**
 * The printed number of one of our invoices or credit notes:
 * `AOS-2083/84-000001`, `AOS-CN-2083/84-000001`. One series per kind and
 * fiscal year, so each starts at 1.
 *
 * @param kind - Invoice or credit note
 * @param fiscalYearLabel - The series' fiscal year
 * @param sequence - The position in the series, from 1
 */
export function formatPlatformDocumentNumber(
  kind: PlatformSeriesKind,
  fiscalYearLabel: string,
  sequence: number,
): string {
  const padded = String(sequence).padStart(NUMBER_DIGITS, '0');
  return `${NUMBER_PREFIX[kind]}${fiscalYearLabel}-${padded}`;
}

// ---------- Money ----------

export const MAX_PLATFORM_INVOICE_LINES = 20;
export const MAX_PLATFORM_LINE_QUANTITY = 1000;
/** Rs 1 crore in paisa per unit: far above any plan, far below the safe integer limit. */
export const MAX_PLATFORM_UNIT_AMOUNT_MINOR = 1_000_000_000;

export interface PlatformLineInput {
  description: string;
  quantity: number;
  unitAmountMinor: number;
}

export interface PricedPlatformLine extends PlatformLineInput {
  amountMinor: number;
  vatMinor: number;
}

export interface PricedPlatformInvoice {
  lines: PricedPlatformLine[];
  subtotalMinor: number;
  vatMinor: number;
  totalMinor: number;
}

/**
 * Prices invoice lines: each line is quantity times unit amount, with VAT on
 * the line rounded half up. Totals are plain sums; no rounding happens there.
 *
 * @param lines - Lines as finance entered them, already bounded by the schema
 * @param rateBasisPoints - VAT rate, 1300 for 13 %
 * @returns The priced lines and totals, in paisa
 */
export function pricePlatformLines(
  lines: readonly PlatformLineInput[],
  rateBasisPoints: number,
): PricedPlatformInvoice {
  const priced = lines.map((line) => {
    const amountMinor = line.quantity * line.unitAmountMinor;
    return { ...line, amountMinor, vatMinor: lineVatMinor(amountMinor, rateBasisPoints) };
  });
  const subtotalMinor = priced.reduce((sum, line) => sum + line.amountMinor, 0);
  const vatMinor = priced.reduce((sum, line) => sum + line.vatMinor, 0);
  return { lines: priced, subtotalMinor, vatMinor, totalMinor: subtotalMinor + vatMinor };
}

/**
 * The per-branch price an invoice's plan line uses: a custom price while it
 * is in force on the given day, otherwise the plan's price. A custom price is
 * in force only before its end date; one with no end date is not applied.
 * The organisation's billing page uses the same rule, so its estimate and
 * our invoice agree.
 *
 * @param planPriceMinor - The plan's per-branch price
 * @param subscription - The custom price and its end, if any
 * @param on - The period start on an invoice; today on the billing page
 * @returns The per-branch price, in minor units
 */
export function platformBranchPriceMinor(
  planPriceMinor: number,
  subscription: { customPriceMinorUnits: number | null; customPriceEndsAt: Date | null },
  on: Date,
): number {
  const { customPriceMinorUnits, customPriceEndsAt } = subscription;
  if (customPriceMinorUnits === null || customPriceEndsAt === null) return planPriceMinor;
  return customPriceEndsAt.getTime() > on.getTime() ? customPriceMinorUnits : planPriceMinor;
}

/** What the organisation owes on an invoice: its total less credit notes. Never below zero. */
export function platformAmountDueMinor(totalMinor: number, creditedMinor: number): number {
  return Math.max(0, totalMinor - creditedMinor);
}

/** What is still to pay: what is due less payments recorded. Never below zero. */
export function platformOutstandingMinor(
  totalMinor: number,
  creditedMinor: number,
  receivedMinor: number,
): number {
  return Math.max(0, platformAmountDueMinor(totalMinor, creditedMinor) - receivedMinor);
}

/**
 * The most a new credit note may take off an invoice: its total less earlier
 * credit notes, whether or not it has been paid. A credit on a paid invoice
 * means money is owed back, which is settled outside the product.
 */
export function platformCreditRoomMinor(totalMinor: number, creditedMinor: number): number {
  return Math.max(0, totalMinor - creditedMinor);
}

/** Whether payments cover what is due, so a person may mark the invoice paid. */
export function platformCoveredByPayments(
  totalMinor: number,
  creditedMinor: number,
  receivedMinor: number,
): boolean {
  return receivedMinor >= platformAmountDueMinor(totalMinor, creditedMinor);
}

const BIG_HALF_DIVISOR = 2n;

/**
 * Splits a credit note's total into amount and VAT in the invoice's own
 * proportion, VAT rounded half up. A credit of the whole invoice gives back
 * exactly the invoice's VAT.
 *
 * @param creditTotalMinor - What the credit takes off, VAT included
 * @param invoice - The invoice's VAT and total
 */
export function splitPlatformCredit(
  creditTotalMinor: number,
  invoice: { vatMinor: number; totalMinor: number },
): { subtotalMinor: number; vatMinor: number } {
  if (invoice.totalMinor <= 0) return { subtotalMinor: creditTotalMinor, vatMinor: 0 };
  const total = BigInt(invoice.totalMinor);
  const vatMinor = Number(
    (BigInt(creditTotalMinor) * BigInt(invoice.vatMinor) * BIG_HALF_DIVISOR + total) /
      (total * BIG_HALF_DIVISOR),
  );
  return { subtotalMinor: creditTotalMinor - vatMinor, vatMinor };
}

/** The payment status after a payment: `part_paid` once anything is received. `paid` is marked. */
export function platformPaymentStatusAfterPayment(receivedMinor: number): PlatformPaymentStatus {
  return receivedMinor > 0 ? 'part_paid' : 'unpaid';
}

// ---------- Schemas: shared parts ----------

const DESCRIPTION_MAX_LENGTH = 200;
const BANK_TEXT_MAX_LENGTH = 100;
const MIN_PAGE_SIZE = 1;

const pageLimit = z._default(
  z.coerce.number().check(z.int(), z.gte(MIN_PAGE_SIZE), z.lte(MAX_PAGE_SIZE)),
  DEFAULT_PAGE_SIZE,
);

export const PlatformInvoiceParamsSchema = z.strictObject({ invoiceId: ObjectIdSchema });

export const BillingPartySchema = z.object({
  name: z.string(),
  panNumber: z.nullable(z.string()),
  address: z.nullable(z.string()),
});

/** Our bank account as printed on an invoice, from configuration, copied at issue. */
export const PlatformBankDetailsSchema = z.object({
  bankName: z.string(),
  accountName: z.string(),
  accountNumber: z.string(),
  branch: z.string(),
});

export type PlatformBankDetails = z.infer<typeof PlatformBankDetailsSchema>;

export const PlatformInvoiceLineSchema = z.object({
  description: z.string(),
  quantity: z.number(),
  unitAmountMinor: z.number(),
  amountMinor: z.number(),
  vatMinor: z.number(),
});

export const PlatformPaymentSchema = z.object({
  id: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  /** `YYYY-MM-DD`: the day the money reached our account. */
  receivedOn: z.string(),
  bankReference: z.string(),
  bankName: z.string(),
  recordedAt: z.string(),
});

export const PlatformCreditNoteSchema = z.object({
  id: z.string(),
  number: z.string(),
  fiscalYearLabel: z.string(),
  invoiceNumber: z.string(),
  reason: z.string(),
  currency: z.string(),
  subtotalMinor: z.number(),
  vatMinor: z.number(),
  totalMinor: z.number(),
  vatRateBasisPoints: z.number(),
  seller: BillingPartySchema,
  buyer: BillingPartySchema,
  issuedAt: z.string(),
});

const invoiceSummaryShape = {
  id: z.string(),
  status: z.enum(PLATFORM_INVOICE_STATUSES),
  number: z.nullable(z.string()),
  fiscalYearLabel: z.nullable(z.string()),
  currency: z.string(),
  /** `YYYY-MM-DD`. */
  periodStart: z.string(),
  /** `YYYY-MM-DD`. */
  periodEnd: z.string(),
  subtotalMinor: z.number(),
  vatMinor: z.number(),
  totalMinor: z.number(),
  creditedMinor: z.number(),
  receivedMinor: z.number(),
  outstandingMinor: z.number(),
  paymentStatus: z.enum(PLATFORM_PAYMENT_STATUSES),
  issuedAt: z.nullable(z.string()),
};

const invoiceDetailShape = {
  ...invoiceSummaryShape,
  lines: z.array(PlatformInvoiceLineSchema),
  vatRateBasisPoints: z.number(),
  vatPackCode: z.string(),
  vatPackVersion: z.string(),
  /** Null on a draft: the details are copied when the invoice is issued. */
  seller: z.nullable(BillingPartySchema),
  buyer: z.nullable(BillingPartySchema),
  /** Where to pay. Null on a draft, and on an invoice issued before it was printed. */
  sellerBank: z.nullable(PlatformBankDetailsSchema),
  /** `YYYY-MM-DD`: the issue day (UTC) plus the payment term. Null on a draft. */
  dueOn: z.nullable(z.string()),
  paidAt: z.nullable(z.string()),
  /** Payments cover what is due, so the invoice may be marked paid. */
  coveredByPayments: z.boolean(),
  payments: z.array(PlatformPaymentSchema),
  creditNotes: z.array(PlatformCreditNoteSchema),
};

// ---------- Admin portal ----------

export const FiscalYearSchema = z.object({
  kind: z.enum(PLATFORM_SERIES_KINDS),
  fiscalYearLabel: z.string(),
  nextNumber: z.number(),
  current: z.boolean(),
});

export const FiscalYearListSchema = z.object({ items: z.array(FiscalYearSchema) });

export const StartFiscalYearBodySchema = z.strictObject({
  label: FiscalYearLabelSchema,
  reason: ReasonSchema,
});

export const StartFiscalYearResultSchema = z.object({ fiscalYearLabel: z.string() });

export const PlatformInvoiceLineInputSchema = z.strictObject({
  description: z.string().check(z.trim(), z.minLength(1), z.maxLength(DESCRIPTION_MAX_LENGTH)),
  quantity: z.int().check(z.gte(1), z.lte(MAX_PLATFORM_LINE_QUANTITY)),
  unitAmountMinor: z.int().check(z.gte(0), z.lte(MAX_PLATFORM_UNIT_AMOUNT_MINOR)),
});

/**
 * A draft for finance to check before a number is used. `planLine` adds the
 * plan in force at its per-branch price for the open branches; `lines` adds
 * anything else (a pro-rata upgrade is entered here by hand).
 */
export const DraftPlatformInvoiceBodySchema = z
  .strictObject({
    periodStart: DateOnlySchema,
    periodEnd: DateOnlySchema,
    planLine: z.boolean(),
    lines: z.array(PlatformInvoiceLineInputSchema).check(z.maxLength(MAX_PLATFORM_INVOICE_LINES)),
    reason: ReasonSchema,
  })
  .check(
    z.refine((body) => body.periodStart <= body.periodEnd, {
      error: 'The period must end on or after its start',
      path: ['periodEnd'],
    }),
    z.refine((body) => body.planLine || body.lines.length > 0, {
      error: 'Add the plan line or at least one line',
      path: ['lines'],
    }),
  );

export const RecordPlatformPaymentBodySchema = z.strictObject({
  amountMinor: z.int().check(z.gte(1), z.lte(MAX_PLATFORM_UNIT_AMOUNT_MINOR)),
  receivedOn: DateOnlySchema,
  /** As written on the bank statement. */
  bankReference: z.string().check(z.trim(), z.minLength(1), z.maxLength(BANK_TEXT_MAX_LENGTH)),
  /** Which of our accounts received it. */
  bankName: z.string().check(z.trim(), z.minLength(1), z.maxLength(BANK_TEXT_MAX_LENGTH)),
  reason: ReasonSchema,
});

/** `amountMinor` is what the credit takes off the invoice, VAT included. `reason` is printed on it. */
export const IssuePlatformCreditNoteBodySchema = z.strictObject({
  amountMinor: z.int().check(z.gte(1), z.lte(MAX_PLATFORM_UNIT_AMOUNT_MINOR)),
  reason: ReasonSchema,
});

export const PlatformInvoiceChangeResultSchema = z.object({
  organisationId: z.string(),
  invoiceId: z.string(),
});

export const PlatformPaymentResultSchema = z.object({
  organisationId: z.string(),
  invoiceId: z.string(),
  paymentId: z.string(),
});

export const PlatformCreditNoteResultSchema = z.object({
  organisationId: z.string(),
  invoiceId: z.string(),
  creditNoteId: z.string(),
  number: z.string(),
});

/**
 * `paymentStatus` applies to issued invoices only: with it, the list is of
 * issued invoices, and `status` may be left out or be `issued`.
 */
export const AdminPlatformInvoiceListQuerySchema = z
  .strictObject({
    organisationId: z.optional(ObjectIdSchema),
    status: z.optional(z.enum(PLATFORM_INVOICE_STATUSES)),
    paymentStatus: z.optional(z.enum(PLATFORM_PAYMENT_STATUSES)),
    cursor: z.optional(ObjectIdSchema),
    limit: pageLimit,
  })
  .check(
    z.refine(
      (query) =>
        query.paymentStatus === undefined ||
        query.status === undefined ||
        query.status === 'issued',
      { error: 'Only an issued invoice has a payment status', path: ['paymentStatus'] },
    ),
  );

export const AdminPlatformInvoiceSummarySchema = z.object({
  ...invoiceSummaryShape,
  organisationId: z.string(),
  organisationName: z.string(),
});

export const AdminPlatformInvoicePageSchema = z.object({
  items: z.array(AdminPlatformInvoiceSummarySchema),
  nextCursor: z.nullable(z.string()),
});

/**
 * What finance should see before issuing a draft. `buyer_vat_number_missing`: the
 * organisation has no PAN or VAT number in its profile, so none would be printed.
 * Warnings never block issuing; empty on an invoice that is not a draft.
 */
export const PLATFORM_ISSUE_WARNINGS = ['buyer_vat_number_missing'] as const;
export type PlatformIssueWarning = (typeof PLATFORM_ISSUE_WARNINGS)[number];

export const AdminPlatformInvoiceDetailSchema = z.object({
  ...invoiceDetailShape,
  issueWarnings: z.array(z.enum(PLATFORM_ISSUE_WARNINGS)),
  organisationId: z.string(),
  organisationName: z.string(),
  draftedByStaffId: z.string(),
  issuedByStaffId: z.nullable(z.string()),
  paidByStaffId: z.nullable(z.string()),
});

/**
 * The VAT rate our invoices are priced at today, for the admin's new-invoice
 * form to show VAT and the total before saving. From the `np` pack.
 */
export const PlatformVatRateSchema = z.object({
  /** Null when the pack has no settled rate; a draft is then refused. */
  rateBasisPoints: z.nullable(z.number()),
  packCode: z.string(),
  packVersion: z.string(),
});

/** What Dodo last told us about the organisation's subscription. */
export const DodoMirrorSchema = z.object({
  subscriptionId: z.nullable(z.string()),
  status: z.nullable(z.enum(DODO_SUBSCRIPTION_STATUSES)),
  productId: z.nullable(z.string()),
  quantity: z.nullable(z.number()),
  amountMinor: z.nullable(z.number()),
  currency: z.nullable(z.string()),
  nextBillingDate: z.nullable(z.string()),
  lastEventAt: z.nullable(z.string()),
  lastPaymentStatus: z.nullable(z.string()),
  lastPaymentAt: z.nullable(z.string()),
});

export const AdminTenantBillingSchema = z.object({
  organisationId: z.string(),
  subscription: z.nullable(SubscriptionSchema),
  /** Null unless the organisation pays through Dodo and Dodo has told us something. */
  dodo: z.nullable(DodoMirrorSchema),
  /** The plan or price Dodo bills differs from ours (docs/12, "Manual plan changes"). */
  dodoMismatch: z.boolean(),
  dodoMismatchReasons: z.array(z.enum(DODO_MISMATCH_REASONS)),
});

// ---------- The organisation's billing page ----------

export const BillingPlanSchema = z.object({
  code: z.string(),
  name: z.string(),
  /** Per branch, before tax, in the currency's minor unit. */
  priceMinorUnits: z.number(),
  currency: z.string(),
  interval: z.enum(PLAN_INTERVALS),
  includedSeats: z.nullable(z.number()),
  includedFilesPerMonth: z.nullable(z.number()),
});

/**
 * The subscription as the organisation sees it: the plan codes with each
 * plan's display name beside them. A name is null only when the plan record
 * is missing; the page then shows the code.
 */
export const BillingSubscriptionSchema = z.object({
  ...SubscriptionSchema.shape,
  planName: z.nullable(z.string()),
  pendingPlanName: z.nullable(z.string()),
});

export const BillingOverviewSchema = z.object({
  /** The plan in force today; null when the organisation has no subscription. */
  plan: z.nullable(BillingPlanSchema),
  subscription: z.nullable(BillingSubscriptionSchema),
  usage: z.object({
    activeMembers: z.number(),
    openBranches: z.number(),
  }),
  billingRail: z.nullable(z.enum(BILLING_RAILS)),
  /**
   * The owner can ask for a card payment page: the organisation pays through
   * Dodo and Dodo is switched on for Admissions OS. False on the NPR rail.
   */
  cardPaymentAvailable: z.boolean(),
  /**
   * The VAT our invoices would add today, from the same pack figure the
   * invoices use, so the page can show a total. NPR rail only: null on the
   * Dodo rail (Dodo adds its own tax) and without a subscription. Its
   * `rateBasisPoints` is null when the pack has no settled rate.
   */
  vat: z.nullable(PlatformVatRateSchema),
  dodo: z.nullable(
    z.object({
      status: z.nullable(z.enum(DODO_SUBSCRIPTION_STATUSES)),
      nextBillingDate: z.nullable(z.string()),
      lastPaymentStatus: z.nullable(z.string()),
    }),
  ),
});

/** Every plan change is shown as made by Admissions OS support, never a named person. */
export const BillingPlanChangeSchema = z.object({
  id: z.string(),
  kind: z.enum(PLAN_CHANGE_KINDS),
  fromPlanCode: z.nullable(z.string()),
  /** Null when there was no earlier plan, or its record is missing. */
  fromPlanName: z.nullable(z.string()),
  toPlanCode: z.string(),
  /** Null only when the plan record is missing; the page then shows the code. */
  toPlanName: z.nullable(z.string()),
  effect: z.enum(PLAN_CHANGE_EFFECTS),
  effectiveFrom: z.string(),
  customPriceMinorUnits: z.nullable(z.number()),
  customPriceEndsAt: z.nullable(z.string()),
  pilotEndsAt: z.nullable(z.string()),
  at: z.string(),
  changedBy: z.literal('admissions_os_support'),
});

export const BillingPageQuerySchema = z.strictObject({
  cursor: z.optional(ObjectIdSchema),
  limit: pageLimit,
});

export const BillingPlanChangePageSchema = z.object({
  items: z.array(BillingPlanChangeSchema),
  nextCursor: z.nullable(z.string()),
});

export const BillingInvoiceSummarySchema = z.object(invoiceSummaryShape);

export const BillingInvoicePageSchema = z.object({
  items: z.array(BillingInvoiceSummarySchema),
  nextCursor: z.nullable(z.string()),
});

/** One issued invoice with everything the printable view needs. The web renders it; no PDF. */
export const BillingInvoiceDetailSchema = z.object(invoiceDetailShape);

export const CHECKOUT_STATES = ['none', 'pending', 'ready', 'failed'] as const;

/** A Dodo checkout link. The web opens `checkoutUrl` as an external link the API returned. */
export const BillingCheckoutSchema = z.object({
  state: z.enum(CHECKOUT_STATES),
  checkoutUrl: z.nullable(z.string()),
});

/** The answer to asking for a checkout link: the state, and the subscription it is for. */
export const BillingCheckoutRequestSchema = z.object({
  state: z.enum(CHECKOUT_STATES),
  checkoutUrl: z.nullable(z.string()),
  subscriptionId: z.string(),
});

export type FiscalYear = z.infer<typeof FiscalYearSchema>;
export type StartFiscalYearBody = z.infer<typeof StartFiscalYearBodySchema>;
export type DraftPlatformInvoiceBody = z.infer<typeof DraftPlatformInvoiceBodySchema>;
export type RecordPlatformPaymentBody = z.infer<typeof RecordPlatformPaymentBodySchema>;
export type IssuePlatformCreditNoteBody = z.infer<typeof IssuePlatformCreditNoteBodySchema>;
export type AdminPlatformInvoiceListQuery = z.infer<typeof AdminPlatformInvoiceListQuerySchema>;
export type AdminPlatformInvoiceSummary = z.infer<typeof AdminPlatformInvoiceSummarySchema>;
export type AdminPlatformInvoiceDetail = z.infer<typeof AdminPlatformInvoiceDetailSchema>;
export type AdminTenantBilling = z.infer<typeof AdminTenantBillingSchema>;
export type BillingParty = z.infer<typeof BillingPartySchema>;
export type BillingOverview = z.infer<typeof BillingOverviewSchema>;
export type BillingSubscription = z.infer<typeof BillingSubscriptionSchema>;
export type BillingPlanChange = z.infer<typeof BillingPlanChangeSchema>;
export type BillingPageQuery = z.infer<typeof BillingPageQuerySchema>;
export type BillingInvoiceSummary = z.infer<typeof BillingInvoiceSummarySchema>;
export type BillingInvoiceDetail = z.infer<typeof BillingInvoiceDetailSchema>;
export type BillingCheckout = z.infer<typeof BillingCheckoutSchema>;
export type BillingCheckoutRequest = z.infer<typeof BillingCheckoutRequestSchema>;
export type DodoMirror = z.infer<typeof DodoMirrorSchema>;
export type PlatformVatRate = z.infer<typeof PlatformVatRateSchema>;
export type PlatformPayment = z.infer<typeof PlatformPaymentSchema>;
export type PlatformCreditNote = z.infer<typeof PlatformCreditNoteSchema>;
