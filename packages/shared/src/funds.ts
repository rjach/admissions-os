import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { DateOnlySchema, MemberRefSchema } from './records';

/**
 * The funds worksheet of a visa case (`docs/03-workflows.md`, step 8): what
 * the student must show for the first year, compared with the evidence on
 * file. Living costs come from the destination pack with their source; tuition
 * and travel are entered by staff (the pack has no sourced travel figure).
 *
 * Money is integer minor units with a currency. Amounts in different
 * currencies are never added: NPR evidence is converted to AUD once, with a
 * rate a person entered, rounding toward the lower amount.
 */

export const FUNDS_CURRENCIES = ['NPR', 'AUD'] as const;
export type FundsCurrency = (typeof FUNDS_CURRENCIES)[number];

/** The currency every requirement is stated in. The destination pack's figures must use it. */
export const FUNDS_REQUIRED_CURRENCY = 'AUD' satisfies FundsCurrency;

/** Pack figure codes the worksheet reads. Values stay in the pack. */
export const FUNDS_FIGURE_CODES = {
  student: 'au.living.student',
  partner: 'au.living.partner',
  child: 'au.living.child',
} as const;
export type FundsFigureKey = keyof typeof FUNDS_FIGURE_CODES;

/** The application rule shown beside the partner and child lines. */
export const FUNDS_FAMILY_RULE_CODE = 'au.family.include';

export const FUNDS_COMPONENTS = [
  'living_student',
  'living_partner',
  'living_child',
  'tuition_first_year',
  'travel',
] as const;
export type FundsComponent = (typeof FUNDS_COMPONENTS)[number];

/** `rate_missing`: NPR evidence and no rate, so there is no total to compare. */
export const FUNDS_STATUSES = ['covered', 'shortfall', 'rate_missing'] as const;
export type FundsStatus = (typeof FUNDS_STATUSES)[number];

// Bounds keep every product and sum below Number.MAX_SAFE_INTEGER.
const MAX_AMOUNT_MINOR = 1_000_000_000_000;
const MAX_RATE_MINOR = 100_000_000;
const MAX_PARTNERS = 1;
const MAX_CHILDREN = 20;
export const MAX_FUNDS_EVIDENCE_LINES = 30;
/** Minor units per major unit in both NPR (paisa) and AUD (cents). */
const MINOR_PER_MAJOR = 100n;

const AmountMinorSchema = z.int().check(z.gte(0), z.lte(MAX_AMOUNT_MINOR));

export const FundsEvidenceLineSchema = z.strictObject({
  /** An approved document of this student. Loaded through the tenant client, never trusted. */
  documentId: ObjectIdSchema,
  amountMinor: AmountMinorSchema,
  currency: z.enum(FUNDS_CURRENCIES),
});

/**
 * NPR per AUD, in paisa: 8853 means 1 AUD = 88.53 NPR. An integer so no
 * float ever touches money. Entered by a person, with the date they read it.
 */
export const FundsExchangeRateSchema = z.strictObject({
  nprMinorPerAud: z.int().check(z.gte(1), z.lte(MAX_RATE_MINOR)),
  ratedOn: DateOnlySchema,
});

export const SaveFundsWorksheetBodySchema = z
  .strictObject({
    partnerCount: z.int().check(z.gte(0), z.lte(MAX_PARTNERS)),
    childCount: z.int().check(z.gte(0), z.lte(MAX_CHILDREN)),
    tuitionFirstYearAudMinor: AmountMinorSchema,
    travelAudMinor: AmountMinorSchema,
    evidence: z.array(FundsEvidenceLineSchema).check(z.maxLength(MAX_FUNDS_EVIDENCE_LINES)),
    exchangeRate: z.optional(FundsExchangeRateSchema),
  })
  .check(
    z.refine(
      (body) => new Set(body.evidence.map((line) => line.documentId)).size === body.evidence.length,
      { error: 'Enter each document once, with its total', path: ['evidence'] },
    ),
  );

export type FundsEvidenceLine = z.infer<typeof FundsEvidenceLineSchema>;
export type FundsExchangeRate = z.infer<typeof FundsExchangeRateSchema>;
export type SaveFundsWorksheetBody = z.infer<typeof SaveFundsWorksheetBodySchema>;

export interface MoneyAmount {
  amountMinor: number;
  currency: string;
}

export interface FundsInput {
  /** Yearly living costs from the destination pack. */
  figures: Record<FundsFigureKey, MoneyAmount>;
  partnerCount: number;
  childCount: number;
  tuitionFirstYearAudMinor: number;
  travelAudMinor: number;
  evidence: readonly { amountMinor: number; currency: FundsCurrency }[];
  exchangeRate: { nprMinorPerAud: number } | null;
}

export interface FundsResult {
  required: {
    components: { component: FundsComponent; amountMinor: number }[];
    totalAudMinor: number;
  };
  evidence: {
    audMinor: number;
    nprMinor: number;
    /** NPR converted to AUD, rounded down. Null when there is NPR evidence and no rate. */
    nprAsAudMinor: number | null;
    totalAudMinor: number | null;
  };
  /** Zero when covered. Null when there is no evidence total. */
  shortfallAudMinor: number | null;
  status: FundsStatus;
}

export type FundsCalculation =
  | { ok: true; result: FundsResult }
  | { ok: false; reason: 'figure_not_in_required_currency'; figure: FundsFigureKey };

function sumOf(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0);
}

/**
 * Converts NPR to AUD with integer maths, rounding toward the lower amount
 * (floor). Rounding down means the worksheet never shows more evidence than
 * the documents hold.
 *
 * @param nprMinor - Paisa
 * @param nprMinorPerAud - Paisa per one AUD
 * @returns Cents
 */
export function nprToAudMinorRoundedDown(nprMinor: number, nprMinorPerAud: number): number {
  // BigInt division truncates, which is floor for non-negative values.
  return Number((BigInt(nprMinor) * MINOR_PER_MAJOR) / BigInt(nprMinorPerAud));
}

function firstNonAudFigure(figures: FundsInput['figures']): FundsFigureKey | undefined {
  const keys = Object.keys(FUNDS_FIGURE_CODES) as FundsFigureKey[];
  return keys.find((key) => figures[key].currency !== FUNDS_REQUIRED_CURRENCY);
}

/**
 * The worksheet's sums. Pure: the API saves the result with the inputs, the
 * web can show the same numbers while a person types.
 *
 * @param input - Pack figures, counts, staff-entered amounts, evidence and the rate
 * @returns The required total, the evidence total and the shortfall, all in AUD minor units;
 *   or a refusal when a pack figure is not in AUD (amounts are never added across currencies)
 */
export function calculateFunds(input: FundsInput): FundsCalculation {
  const wrongFigure = firstNonAudFigure(input.figures);
  if (wrongFigure) {
    return { ok: false, reason: 'figure_not_in_required_currency', figure: wrongFigure };
  }
  const components: FundsResult['required']['components'] = [
    { component: 'living_student', amountMinor: input.figures.student.amountMinor },
    {
      component: 'living_partner',
      amountMinor: input.figures.partner.amountMinor * input.partnerCount,
    },
    { component: 'living_child', amountMinor: input.figures.child.amountMinor * input.childCount },
    { component: 'tuition_first_year', amountMinor: input.tuitionFirstYearAudMinor },
    { component: 'travel', amountMinor: input.travelAudMinor },
  ];
  const requiredTotal = sumOf(components.map((line) => line.amountMinor));

  const amountsIn = (currency: FundsCurrency) =>
    sumOf(input.evidence.filter((line) => line.currency === currency).map((l) => l.amountMinor));
  const audMinor = amountsIn('AUD');
  const nprMinor = amountsIn('NPR');
  // NPR lines are summed in NPR first, then converted once: one rounding, not one per line.
  const nprAsAudMinor =
    nprMinor === 0
      ? 0
      : input.exchangeRate === null
        ? null
        : nprToAudMinorRoundedDown(nprMinor, input.exchangeRate.nprMinorPerAud);
  const evidenceTotal = nprAsAudMinor === null ? null : audMinor + nprAsAudMinor;
  const shortfall = evidenceTotal === null ? null : Math.max(0, requiredTotal - evidenceTotal);
  const status: FundsStatus =
    shortfall === null ? 'rate_missing' : shortfall === 0 ? 'covered' : 'shortfall';

  return {
    ok: true,
    result: {
      required: { components, totalAudMinor: requiredTotal },
      evidence: { audMinor, nprMinor, nprAsAudMinor, totalAudMinor: evidenceTotal },
      shortfallAudMinor: shortfall,
      status,
    },
  };
}

// ---------- Output ----------

const FundsResultSchema = z.object({
  required: z.object({
    components: z.array(z.object({ component: z.enum(FUNDS_COMPONENTS), amountMinor: z.number() })),
    totalAudMinor: z.number(),
  }),
  evidence: z.object({
    audMinor: z.number(),
    nprMinor: z.number(),
    nprAsAudMinor: z.nullable(z.number()),
    totalAudMinor: z.nullable(z.number()),
  }),
  shortfallAudMinor: z.nullable(z.number()),
  status: z.enum(FUNDS_STATUSES),
});

/** A pack figure with where it came from, as shown beside the line that uses it. */
export const FundsFigureSchema = z.object({
  key: z.enum(['student', 'partner', 'child']),
  code: z.string(),
  labelEn: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  sourceIds: z.array(z.string()),
  retrievedOn: z.string(),
  confidence: z.string(),
  noteEn: z.nullable(z.string()),
});

const PackRefSchema = z.object({
  code: z.string(),
  version: z.string(),
  status: z.string(),
  nextReview: z.string(),
});

export const FundsWorksheetSchema = z.object({
  visaCaseId: z.string(),
  /** What a save would use now: the destination pack's figures and the family rule. */
  current: z.object({
    pack: PackRefSchema,
    figures: z.array(FundsFigureSchema),
    familyRule: z.object({
      code: z.string(),
      ruleEn: z.string(),
      behaviourEn: z.nullable(z.string()),
      sourceIds: z.array(z.string()),
      retrievedOn: z.string(),
      confidence: z.string(),
      noteEn: z.nullable(z.string()),
    }),
  }),
  /** The last saved worksheet with the pack version it used, or null when none is saved. */
  saved: z.nullable(
    z.object({
      pack: z.object({ code: z.string(), version: z.string() }),
      figures: z.array(FundsFigureSchema),
      partnerCount: z.number(),
      childCount: z.number(),
      tuitionFirstYearAudMinor: z.number(),
      travelAudMinor: z.number(),
      evidence: z.array(
        z.object({
          documentId: z.string(),
          amountMinor: z.number(),
          currency: z.enum(FUNDS_CURRENCIES),
        }),
      ),
      exchangeRate: z.nullable(z.object({ nprMinorPerAud: z.number(), ratedOn: z.string() })),
      result: FundsResultSchema,
      savedBy: z.nullable(MemberRefSchema),
      savedAt: z.string(),
    }),
  ),
});

export const FundsWorksheetChangeResultSchema = z.object({
  visaCaseId: z.string(),
  status: z.enum(FUNDS_STATUSES),
});

export type FundsWorksheet = z.infer<typeof FundsWorksheetSchema>;
export type FundsFigure = z.infer<typeof FundsFigureSchema>;
