import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import type { Role } from './permissions';
import { DateOnlySchema, MemberRefSchema, PageLimitSchema, SearchTextSchema } from './records';
import type { StageMachine } from './stage-machine';

/**
 * Fees (Release 1, area 6; `docs/03-workflows.md` steps 3 and 9): the
 * consultancy's fee schedule, invoices, receipts and refunds.
 *
 * Money is integer paisa (`amountMinor`) in NPR. No float ever touches an
 * amount: VAT and refund shares are integer basis points (1 bp = 0.01 %),
 * and every division is done on BigInt with the rounding named below.
 */

export const FEE_CURRENCY = 'NPR';
export type FeeCurrency = typeof FEE_CURRENCY;

/** 100 % in basis points. */
export const BASIS_POINTS_WHOLE = 10_000;

/**
 * How a student paid the consultancy. Bank and digital channels only: the
 * product has no cash value (`docs/09-compliance-and-legal.md`, "Fees by bank
 * or digital channel only").
 */
export const PAYMENT_CHANNELS = [
  'bank_transfer',
  'bank_deposit',
  'cheque',
  'connect_ips',
  'fonepay',
  'esewa',
  'khalti',
] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];

export const REFUND_REASONS = [
  'visa_refused',
  'student_withdrew',
  'service_not_provided',
  'overpayment',
  'other',
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

export const REFUND_STATUSES = ['requested', 'approved', 'declined', 'paid'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** Refunds that count against what can still be refunded: everything not declined. */
export const REFUND_COMMITTED_STATUSES = [
  'requested',
  'approved',
  'paid',
] as const satisfies readonly RefundStatus[];

const REFUND_DECIDERS = ['owner'] as const satisfies readonly Role[];
const REFUND_PAYERS = ['owner', 'finance'] as const satisfies readonly Role[];

/**
 * Refund status changes and who may make each (Release 1 plan, area 6): the
 * owner approves or declines, including their own request; the owner or
 * finance records the payment. Declined and paid are final.
 */
export const REFUND_STATUS_MACHINE: StageMachine<RefundStatus> = {
  requested: [
    { to: 'approved', roles: REFUND_DECIDERS },
    { to: 'declined', roles: REFUND_DECIDERS },
  ],
  approved: [{ to: 'paid', roles: REFUND_PAYERS }],
  declined: [],
  paid: [],
};

/** An invoice's payment state. Stored so lists filter on an index. */
export const INVOICE_PAYMENT_STATUSES = ['unpaid', 'part_paid', 'paid', 'void'] as const;
export type InvoicePaymentStatus = (typeof INVOICE_PAYMENT_STATUSES)[number];

export const RECEIPT_STATES = ['live', 'void'] as const;
export type ReceiptState = (typeof RECEIPT_STATES)[number];

export const FEE_SCHEDULE_STATUSES = ['active', 'archived'] as const;
export type FeeScheduleStatus = (typeof FEE_SCHEDULE_STATUSES)[number];

/** The `np` pack figure that holds the standard VAT rate (kind `rate`). The value stays in the pack. */
export const VAT_RATE_FIGURE_CODE = 'np.vat.standard_rate';

/** One continuous series per organisation for each kind (Release 1 plan, area 6). */
export const DOCUMENT_NUMBER_KINDS = ['invoice', 'receipt'] as const;
export type DocumentNumberKind = (typeof DOCUMENT_NUMBER_KINDS)[number];

const DOCUMENT_NUMBER_PREFIX: Record<DocumentNumberKind, string> = {
  invoice: 'INV-',
  receipt: 'RCT-',
};
const DOCUMENT_NUMBER_DIGITS = 6;

/**
 * The printed number of an invoice or receipt: `INV-000001`. Numbers past
 * 999999 keep every digit.
 *
 * @param kind - Invoice or receipt
 * @param sequence - The position in the organisation's series, from 1
 */
export function formatDocumentNumber(kind: DocumentNumberKind, sequence: number): string {
  return `${DOCUMENT_NUMBER_PREFIX[kind]}${String(sequence).padStart(DOCUMENT_NUMBER_DIGITS, '0')}`;
}

// ---------- Money ----------

// Bounds keep every sum below Number.MAX_SAFE_INTEGER; products are done on BigInt.
/** Rs 1,000,000,000 in paisa: far above any service fee, far below the safe integer limit. */
export const MAX_FEE_AMOUNT_MINOR = 100_000_000_000;
export const MAX_INVOICE_LINES = 20;

const BIG_WHOLE = BigInt(BASIS_POINTS_WHOLE);
const BIG_HALF = BIG_WHOLE / 2n;

/**
 * VAT on one line at a basis-point rate, rounded half up to the paisa
 * (Release 1 plan, area 6: "Rounded half up per line, in paisa").
 *
 * @param amountMinor - The line amount before VAT, in paisa, not negative
 * @param rateBasisPoints - The rate, 0 to 10000 (1300 is 13 %)
 * @returns The VAT in paisa
 */
export function lineVatMinor(amountMinor: number, rateBasisPoints: number): number {
  return Number((BigInt(amountMinor) * BigInt(rateBasisPoints) + BIG_HALF) / BIG_WHOLE);
}

export interface PricedLine {
  amountMinor: number;
  vatMinor: number;
}

export interface InvoiceTotals {
  subtotalMinor: number;
  vatMinor: number;
  totalMinor: number;
}

function sumOf(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0);
}

/**
 * An invoice's totals: the sum of line amounts, the sum of line VAT (each
 * already rounded) and their sum. No rounding happens here.
 */
export function invoiceTotals(lines: readonly PricedLine[]): InvoiceTotals {
  const subtotalMinor = sumOf(lines.map((line) => line.amountMinor));
  const vatMinor = sumOf(lines.map((line) => line.vatMinor));
  return { subtotalMinor, vatMinor, totalMinor: subtotalMinor + vatMinor };
}

/**
 * What is still to pay on an invoice: its total less its live receipts.
 * Never below zero (receipts are capped at the outstanding amount, so this
 * only guards against a bad row).
 */
export function outstandingMinor(totalMinor: number, liveReceiptsMinor: number): number {
  return Math.max(0, totalMinor - liveReceiptsMinor);
}

/** The payment state of a live invoice from its total and its live receipts. */
export function paymentStatusOf(totalMinor: number, receivedMinor: number): InvoicePaymentStatus {
  if (receivedMinor <= 0) return totalMinor === 0 ? 'paid' : 'unpaid';
  return receivedMinor >= totalMinor ? 'paid' : 'part_paid';
}

export interface RefusalRefundInvoice {
  /** Invoice total including VAT, paisa. */
  totalMinor: number;
  /** Live receipts against the invoice, paisa. */
  receivedMinor: number;
  lines: readonly { totalMinor: number; refusalRefundBps: number }[];
}

/**
 * The refund owed to a student after a visa refusal (Release 1 plan, area 6):
 *
 *   owed = max(0, Σ over live invoices of
 *                   floor(received × Σ(line total × line refusalRefundBps) / invoice total / 10000)
 *                 − refunds paid)
 *
 * Line total includes the line's VAT. Each invoice's share is rounded down to
 * the paisa, once (the plan's "rounded down"); the owner can always refund
 * more. An invoice with a zero total contributes nothing. Refunds paid for
 * any reason are subtracted, since they all return money the student paid.
 *
 * @param invoices - The student's live invoices only; void invoices are left out by the caller
 * @param refundsPaidMinor - Refunds already paid to the student, any reason
 * @returns Paisa still owed, never below zero
 */
export function refusalRefundOwedMinor(
  invoices: readonly RefusalRefundInvoice[],
  refundsPaidMinor: number,
): number {
  let entitled = 0n;
  for (const invoice of invoices) {
    if (invoice.totalMinor <= 0) continue;
    const weighted = invoice.lines.reduce(
      (total, line) => total + BigInt(line.totalMinor) * BigInt(line.refusalRefundBps),
      0n,
    );
    // BigInt division truncates, which is floor for non-negative values.
    entitled += (BigInt(invoice.receivedMinor) * weighted) / BigInt(invoice.totalMinor) / BIG_WHOLE;
  }
  const owed = entitled - BigInt(refundsPaidMinor);
  return owed > 0n ? Number(owed) : 0;
}

const RUPEE_FORMAT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const PAISA_PER_RUPEE = 100;

/**
 * An NPR amount as Nepal writes it, with lakh grouping: 250000000 paisa is
 * `Rs 25,00,000.00`.
 *
 * @param amountMinor - Paisa
 */
export function formatNpr(amountMinor: number): string {
  const rupees = Math.trunc(amountMinor / PAISA_PER_RUPEE);
  const paisa = amountMinor % PAISA_PER_RUPEE;
  // Formatting the whole rupees and the paisa apart keeps the amount exact.
  return `Rs ${RUPEE_FORMAT.format(rupees)}.${String(paisa).padStart(2, '0')}`;
}

// ---------- Schemas ----------

const NAME_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 1000;
const REASON_MAX_LENGTH = 1000;
const REFERENCE_MAX_LENGTH = 100;
const BANK_MAX_LENGTH = 100;
const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

const FeeNameSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(NAME_MAX_LENGTH));
const DescriptionSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(DESCRIPTION_MAX_LENGTH));
/** Why: an override, a void, a refund note, a decision. Can name people: personal. */
const ReasonTextSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(REASON_MAX_LENGTH));
/** A bank or transaction reference as printed on the slip or the app. Personal. */
const ReferenceSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(REFERENCE_MAX_LENGTH));
const AmountMinorSchema = z.int().check(z.gte(0), z.lte(MAX_FEE_AMOUNT_MINOR));
const PositiveAmountMinorSchema = z.int().check(z.gte(1), z.lte(MAX_FEE_AMOUNT_MINOR));
const BasisPointsSchema = z.int().check(z.gte(0), z.lte(BASIS_POINTS_WHOLE));

// Schedule

export const FeeScheduleItemParamsSchema = z.strictObject({ scheduleItemId: ObjectIdSchema });

export const FeeScheduleQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  status: z._default(z.enum(FEE_SCHEDULE_STATUSES), 'active'),
});

export const FeeScheduleItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.nullable(z.string()),
  amountMinor: z.number(),
  currency: z.literal(FEE_CURRENCY),
  vatApplies: z.boolean(),
  /** The share refunded when the visa is refused: the consultancy's own term. */
  refusalRefundBps: z.number(),
  status: z.enum(FEE_SCHEDULE_STATUSES),
  updatedAt: z.string(),
});

export const CreateFeeScheduleItemBodySchema = z.strictObject({
  name: FeeNameSchema,
  description: z.optional(DescriptionSchema),
  amountMinor: AmountMinorSchema,
  vatApplies: z.boolean(),
  refusalRefundBps: BasisPointsSchema,
});

/** Send only what changes. `description: null` clears it. Invoices already issued keep their copy. */
export const UpdateFeeScheduleItemBodySchema = z
  .strictObject({
    name: z.optional(FeeNameSchema),
    description: z.optional(z.nullable(DescriptionSchema)),
    amountMinor: z.optional(AmountMinorSchema),
    vatApplies: z.optional(z.boolean()),
    refusalRefundBps: z.optional(BasisPointsSchema),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const FeeScheduleChangeResultSchema = z.object({ scheduleItemId: z.string() });

/** The active schedule as plain text, to paste on the consultancy's own website. */
export const FeeSchedulePublicationSchema = z.object({
  text: z.string(),
  itemCount: z.number(),
  /** `YYYY-MM-DD`, UTC. */
  generatedOn: z.string(),
});

// Students, as fee records name them

/** A student on a fee record: the name only. Finance never sees the student record. */
export const FeeStudentSchema = z.object({ id: z.string(), fullName: z.string() });

export const FeeStudentSearchBodySchema = z.strictObject({
  text: SearchTextSchema,
  limit: PageLimitSchema,
});

export const FeeStudentSearchResultSchema = z.object({ items: z.array(FeeStudentSchema) });

// Invoices

export const InvoiceParamsSchema = z.strictObject({ invoiceId: ObjectIdSchema });

export const IssueInvoiceLineSchema = z
  .strictObject({
    /** A schedule item of this organisation. Loaded through the tenant client, never trusted. */
    scheduleItemId: ObjectIdSchema,
    /** A different amount from the schedule's: needs `fee.override` and a reason. */
    amountMinor: z.optional(AmountMinorSchema),
    overrideReason: z.optional(ReasonTextSchema),
  })
  .check(
    z.refine((line) => line.overrideReason === undefined || line.amountMinor !== undefined, {
      error: 'A reason is only for a changed amount',
      path: ['overrideReason'],
    }),
  );

export const IssueInvoiceBodySchema = z.strictObject({
  studentId: ObjectIdSchema,
  lines: z.array(IssueInvoiceLineSchema).check(z.minLength(1), z.maxLength(MAX_INVOICE_LINES)),
});

export const InvoiceListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  status: z.optional(z.enum(INVOICE_PAYMENT_STATUSES)),
});

export const InvoiceLineSchema = z.object({
  scheduleItemId: z.string(),
  name: z.string(),
  amountMinor: z.number(),
  vatMinor: z.number(),
  totalMinor: z.number(),
  refusalRefundBps: z.number(),
  /** Set when the amount differs from the schedule's. */
  overrideReason: z.nullable(z.string()),
});

export const InvoiceListItemSchema = z.object({
  id: z.string(),
  number: z.string(),
  student: FeeStudentSchema,
  issuedAt: z.string(),
  totalMinor: z.number(),
  receivedMinor: z.number(),
  outstandingMinor: z.number(),
  currency: z.literal(FEE_CURRENCY),
  paymentStatus: z.enum(INVOICE_PAYMENT_STATUSES),
});

/** The VAT rate charged, from the pack, as it was when the invoice was issued. */
export const InvoiceVatSchema = z.object({
  rateBasisPoints: z.number(),
  packCode: z.string(),
  packVersion: z.string(),
});

export const VAT_UNAVAILABLE_REASONS = ['no_vat_number', 'rate_unavailable'] as const;

/**
 * VAT as an invoice issued now would apply it, for the issue dialog to show
 * VAT and the total before issuing. Lines use `lineVatMinor` with this rate.
 */
export const VatTermsSchema = z.object({
  vatNumber: z.nullable(z.string()),
  /** Null when there is no VAT number, or the pack has no settled rate. */
  rateBasisPoints: z.nullable(z.number()),
  packCode: z.string(),
  packVersion: z.string(),
  unavailableReason: z.nullable(z.enum(VAT_UNAVAILABLE_REASONS)),
});

export const VoidRecordSchema = z.object({
  voidedAt: z.string(),
  reason: z.string(),
  voidedBy: z.nullable(MemberRefSchema),
});

/** The organisation and office printed on an invoice or a receipt. */
export const FeeIssuerSchema = z.object({
  /** Trading name. */
  name: z.string(),
  legalName: z.nullable(z.string()),
  licenceNumber: z.nullable(z.string()),
  /** The VAT number printed when the invoice was issued; null when the organisation had none. */
  vatNumber: z.nullable(z.string()),
  branch: z.object({ id: z.string(), name: z.string() }),
});

export const InvoiceReceiptRefSchema = z.object({
  id: z.string(),
  number: z.string(),
  amountMinor: z.number(),
  paidOn: z.string(),
  channel: z.enum(PAYMENT_CHANNELS),
  state: z.enum(RECEIPT_STATES),
});

export const MAX_RECEIPTS_ON_INVOICE_VIEW = 100;

/** One invoice, for the printable view. */
export const InvoiceSchema = z.object({
  ...InvoiceListItemSchema.shape,
  issuer: FeeIssuerSchema,
  lines: z.array(InvoiceLineSchema),
  subtotalMinor: z.number(),
  vatMinor: z.number(),
  /** Null when no line was charged VAT. */
  vat: z.nullable(InvoiceVatSchema),
  issuedBy: z.nullable(MemberRefSchema),
  void: z.nullable(VoidRecordSchema),
  receipts: z.array(InvoiceReceiptRefSchema),
});

export const VoidBodySchema = z.strictObject({ reason: ReasonTextSchema });

export const InvoiceChangeResultSchema = z.object({ invoiceId: z.string(), number: z.string() });

// Receipts

export const ReceiptParamsSchema = z.strictObject({ receiptId: ObjectIdSchema });

export const RecordReceiptBodySchema = z.strictObject({
  amountMinor: PositiveAmountMinorSchema,
  channel: z.enum(PAYMENT_CHANNELS),
  /** The day the money reached the consultancy's account. Not in the future. */
  paidOn: DateOnlySchema,
  /** Required: a receipt without a bank or transaction reference cannot be traced. */
  bankReference: ReferenceSchema,
});

export const ReceiptListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  state: z.optional(z.enum(RECEIPT_STATES)),
});

export const ReceiptListItemSchema = z.object({
  id: z.string(),
  number: z.string(),
  invoiceId: z.string(),
  invoiceNumber: z.string(),
  student: FeeStudentSchema,
  amountMinor: z.number(),
  currency: z.literal(FEE_CURRENCY),
  channel: z.enum(PAYMENT_CHANNELS),
  paidOn: z.string(),
  state: z.enum(RECEIPT_STATES),
  recordedAt: z.string(),
});

/** One receipt, for the printable view. */
export const ReceiptSchema = z.object({
  ...ReceiptListItemSchema.shape,
  issuer: FeeIssuerSchema,
  bankReference: z.string(),
  recordedBy: z.nullable(MemberRefSchema),
  void: z.nullable(VoidRecordSchema),
});

export const ReceiptChangeResultSchema = z.object({ receiptId: z.string(), number: z.string() });

// Refunds

export const RefundParamsSchema = z.strictObject({ refundId: ObjectIdSchema });

export const RequestRefundBodySchema = z
  .strictObject({
    /** Optional: a refund against one invoice is capped by that invoice's receipts too. */
    invoiceId: z.optional(ObjectIdSchema),
    amountMinor: PositiveAmountMinorSchema,
    reasonCategory: z.enum(REFUND_REASONS),
    note: z.optional(ReasonTextSchema),
  })
  .check(
    z.refine((body) => body.reasonCategory !== 'other' || body.note !== undefined, {
      error: 'Say why when the reason is other',
      path: ['note'],
    }),
  );

export const REFUND_DECISIONS = ['approved', 'declined'] as const;

export const DecideRefundBodySchema = z
  .strictObject({
    decision: z.enum(REFUND_DECISIONS),
    note: z.optional(ReasonTextSchema),
  })
  .check(
    z.refine((body) => body.decision !== 'declined' || body.note !== undefined, {
      error: 'Say why the refund is declined',
      path: ['note'],
    }),
  );

export const RecordRefundPaymentBodySchema = z.strictObject({
  paidOn: DateOnlySchema,
  channel: z.enum(PAYMENT_CHANNELS),
  reference: ReferenceSchema,
});

export const RefundListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  status: z.optional(z.enum(REFUND_STATUSES)),
});

export const RefundSchema = z.object({
  id: z.string(),
  student: FeeStudentSchema,
  invoiceId: z.nullable(z.string()),
  invoiceNumber: z.nullable(z.string()),
  amountMinor: z.number(),
  currency: z.literal(FEE_CURRENCY),
  reasonCategory: z.enum(REFUND_REASONS),
  note: z.nullable(z.string()),
  status: z.enum(REFUND_STATUSES),
  requestedBy: z.nullable(MemberRefSchema),
  requestedAt: z.string(),
  decidedBy: z.nullable(MemberRefSchema),
  decidedAt: z.nullable(z.string()),
  decisionNote: z.nullable(z.string()),
  payment: z.nullable(
    z.object({ paidOn: z.string(), channel: z.enum(PAYMENT_CHANNELS), reference: z.string() }),
  ),
  /** The statuses this person may move the refund to now. */
  nextStatuses: z.array(z.enum(REFUND_STATUSES)),
});

export const RefundChangeResultSchema = z.object({ refundId: z.string() });

// Refund owed after a visa refusal

export const OwedAfterRefusalItemSchema = z.object({
  student: FeeStudentSchema,
  owedMinor: z.number(),
  currency: z.literal(FEE_CURRENCY),
});

// A student's fees

export const MAX_STUDENT_FEE_RECORDS = 100;

/**
 * An application as the fees page names it, so finance can record a
 * remittance without opening the application: who, what and when, and
 * whether the NOC that unlocks payment is issued. Nothing else of it.
 */
export const FeeApplicationSchema = z.object({
  id: z.string(),
  providerName: z.string(),
  courseName: z.string(),
  /** `YYYY-MM`. */
  intake: z.string(),
  nocIssued: z.boolean(),
});
export type FeeApplication = z.infer<typeof FeeApplicationSchema>;

export const StudentFeesSchema = z.object({
  student: FeeStudentSchema,
  /** The student's applications, newest first, at most MAX_STUDENT_FEE_RECORDS. */
  applications: z.array(FeeApplicationSchema),
  invoices: z.array(
    z.object({ ...InvoiceListItemSchema.shape, lines: z.array(InvoiceLineSchema) }),
  ),
  receipts: z.array(ReceiptListItemSchema),
  refunds: z.array(RefundSchema),
  totals: z.object({
    /** Live invoices. */
    invoicedMinor: z.number(),
    receivedMinor: z.number(),
    outstandingMinor: z.number(),
    refundsPaidMinor: z.number(),
  }),
  /** Null unless the student has a refused visa case. */
  refusalRefund: z.nullable(z.object({ owedMinor: z.number() })),
  /** True when the student has more than MAX_STUDENT_FEE_RECORDS of a kind; the lists hold the newest. */
  truncated: z.boolean(),
  currency: z.literal(FEE_CURRENCY),
});

// Remittance to the institution (`docs/03-workflows.md`, step 7)

export const RecordRemittanceBodySchema = z.strictObject({
  /** The bank that sent the money, as named on its advice. */
  bank: z.string().check(z.trim(), z.minLength(1), z.maxLength(BANK_MAX_LENGTH)),
  paidOn: DateOnlySchema,
  /** Minor units of `currency`. */
  amountMinor: PositiveAmountMinorSchema,
  /** ISO 4217, for example NPR or AUD. */
  currency: z.string().check(z.regex(CURRENCY_CODE_PATTERN, 'Expected a currency code like AUD')),
  reference: ReferenceSchema,
});

export const RemittanceSchema = z.object({
  id: z.string(),
  applicationId: z.string(),
  bank: z.string(),
  paidOn: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  reference: z.string(),
  recordedBy: z.nullable(MemberRefSchema),
  recordedAt: z.string(),
});

export const RemittanceChangeResultSchema = z.object({
  remittanceId: z.string(),
  applicationId: z.string(),
});

export type FeeScheduleItem = z.infer<typeof FeeScheduleItemSchema>;
export type FeeScheduleQuery = z.infer<typeof FeeScheduleQuerySchema>;
export type CreateFeeScheduleItemBody = z.infer<typeof CreateFeeScheduleItemBodySchema>;
export type UpdateFeeScheduleItemBody = z.infer<typeof UpdateFeeScheduleItemBodySchema>;
export type FeeSchedulePublication = z.infer<typeof FeeSchedulePublicationSchema>;
export type FeeStudent = z.infer<typeof FeeStudentSchema>;
export type FeeStudentSearchBody = z.infer<typeof FeeStudentSearchBodySchema>;
export type IssueInvoiceBody = z.infer<typeof IssueInvoiceBodySchema>;
export type InvoiceListQuery = z.infer<typeof InvoiceListQuerySchema>;
export type InvoiceLine = z.infer<typeof InvoiceLineSchema>;
export type InvoiceListItem = z.infer<typeof InvoiceListItemSchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;
export type FeeIssuer = z.infer<typeof FeeIssuerSchema>;
export type VoidBody = z.infer<typeof VoidBodySchema>;
export type VatTerms = z.infer<typeof VatTermsSchema>;
export type RecordReceiptBody = z.infer<typeof RecordReceiptBodySchema>;
export type ReceiptListQuery = z.infer<typeof ReceiptListQuerySchema>;
export type ReceiptListItem = z.infer<typeof ReceiptListItemSchema>;
export type Receipt = z.infer<typeof ReceiptSchema>;
export type RequestRefundBody = z.infer<typeof RequestRefundBodySchema>;
export type DecideRefundBody = z.infer<typeof DecideRefundBodySchema>;
export type RecordRefundPaymentBody = z.infer<typeof RecordRefundPaymentBodySchema>;
export type RefundListQuery = z.infer<typeof RefundListQuerySchema>;
export type Refund = z.infer<typeof RefundSchema>;
export type OwedAfterRefusalItem = z.infer<typeof OwedAfterRefusalItemSchema>;
export type StudentFees = z.infer<typeof StudentFeesSchema>;
export type RecordRemittanceBody = z.infer<typeof RecordRemittanceBodySchema>;
export type Remittance = z.infer<typeof RemittanceSchema>;
