import {
  calculateFunds,
  SaveFundsWorksheetBodySchema,
  type FundsCalculation,
  type FundsCurrency,
  type FundsFigure,
  type FundsWorksheet,
  type SaveFundsWorksheetBody,
} from '@aos/shared';
import { minorToDecimalText, parseMoneyToMinor } from '@/lib/money';

/*
  The funds worksheet as a person edits it: amounts as typed text, converted
  to integer minor units only through parseMoneyToMinor. Pure, so the form
  and its tests share one set of rules.
*/

export interface EvidenceDraft {
  /** A key for the list on screen only. Never sent. */
  key: number;
  documentId: string | null;
  amount: string;
  currency: FundsCurrency;
}

export interface FundsDraft {
  partnerCount: 0 | 1;
  childCount: string;
  tuition: string;
  travel: string;
  evidence: EvidenceDraft[];
  rate: string;
  ratedOn: string;
}

export type FundsDraftErrors = Partial<
  Record<'childCount' | 'tuition' | 'travel' | 'rate' | 'ratedOn' | 'evidence', string>
> & { lines?: Record<number, { document?: string; amount?: string }> };

const MAX_CHILDREN = 20;
const WHOLE_NUMBER = /^\d+$/;
const AMOUNT_ERROR = 'Enter an amount such as 12345.50. Use digits, with at most two decimals.';

/** The form's starting values: the saved worksheet, or an empty one. */
export function draftOf(saved: FundsWorksheet['saved']): FundsDraft {
  if (!saved) {
    return {
      partnerCount: 0,
      childCount: '0',
      tuition: '',
      travel: '',
      evidence: [],
      rate: '',
      ratedOn: '',
    };
  }
  return {
    partnerCount: saved.partnerCount === 1 ? 1 : 0,
    childCount: String(saved.childCount),
    tuition: minorToDecimalText(saved.tuitionFirstYearAudMinor),
    travel: minorToDecimalText(saved.travelAudMinor),
    evidence: saved.evidence.map((line, index) => ({
      key: index,
      documentId: line.documentId,
      amount: minorToDecimalText(line.amountMinor),
      currency: line.currency,
    })),
    rate: saved.exchangeRate ? minorToDecimalText(saved.exchangeRate.nprMinorPerAud) : '',
    ratedOn: saved.exchangeRate?.ratedOn ?? '',
  };
}

function amountOrNull(text: string): number | null {
  const parsed = parseMoneyToMinor(text);
  return parsed.ok ? parsed.minor : null;
}

function childCountOrNull(text: string): number | null {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) return null;
  const count = Number(trimmed);
  return count <= MAX_CHILDREN ? count : null;
}

/**
 * The sums for what is on screen now, with the current pack figures. Amounts
 * that cannot be read yet count as zero, so the totals move as a person types;
 * saving checks every field.
 */
export function liveCalculation(
  figures: readonly FundsFigure[],
  draft: FundsDraft,
): FundsCalculation | null {
  const student = figures.find((figure) => figure.key === 'student');
  const partner = figures.find((figure) => figure.key === 'partner');
  const child = figures.find((figure) => figure.key === 'child');
  if (!student || !partner || !child) return null;
  const rate = amountOrNull(draft.rate);
  return calculateFunds({
    figures: { student, partner, child },
    partnerCount: draft.partnerCount,
    childCount: childCountOrNull(draft.childCount) ?? 0,
    tuitionFirstYearAudMinor: amountOrNull(draft.tuition) ?? 0,
    travelAudMinor: amountOrNull(draft.travel) ?? 0,
    evidence: draft.evidence.map((line) => ({
      amountMinor: amountOrNull(line.amount) ?? 0,
      currency: line.currency,
    })),
    exchangeRate: rate !== null && rate > 0 ? { nprMinorPerAud: rate } : null,
  });
}

function lineErrors(draft: FundsDraft): FundsDraftErrors['lines'] {
  const lines: NonNullable<FundsDraftErrors['lines']> = {};
  const seen = new Set<string>();
  for (const line of draft.evidence) {
    const errors: { document?: string; amount?: string } = {};
    if (!line.documentId) errors.document = 'Choose the approved document.';
    else if (seen.has(line.documentId)) {
      errors.document = 'This document is already on the worksheet. Enter its total once.';
    }
    if (line.documentId) seen.add(line.documentId);
    if (amountOrNull(line.amount) === null) errors.amount = AMOUNT_ERROR;
    if (errors.document || errors.amount) lines[line.key] = errors;
  }
  return lines;
}

function rateErrors(draft: FundsDraft, today: string): FundsDraftErrors {
  const hasNpr = draft.evidence.some((line) => line.currency === 'NPR');
  const rateGiven = draft.rate.trim() !== '' || draft.ratedOn !== '';
  if (!hasNpr && !rateGiven) return {};
  const errors: FundsDraftErrors = {};
  const rate = amountOrNull(draft.rate);
  if (rate === null || rate === 0) errors.rate = 'Enter how many NPR one AUD buys, such as 100.25.';
  if (!draft.ratedOn || draft.ratedOn > today) {
    errors.ratedOn = 'Choose the day you read the rate, on or before today.';
  }
  return errors;
}

/** @returns each field that cannot be saved as typed; empty when the draft can be saved */
export function draftErrors(draft: FundsDraft, today: string): FundsDraftErrors {
  const errors: FundsDraftErrors = { ...rateErrors(draft, today) };
  if (childCountOrNull(draft.childCount) === null) {
    errors.childCount = `Enter a whole number from 0 to ${String(MAX_CHILDREN)}.`;
  }
  if (amountOrNull(draft.tuition) === null) errors.tuition = AMOUNT_ERROR;
  if (amountOrNull(draft.travel) === null) errors.travel = AMOUNT_ERROR;
  const lines = lineErrors(draft);
  if (lines && Object.keys(lines).length > 0) errors.lines = lines;
  return errors;
}

/**
 * The body to save, through the shared schema, or null when the draft has
 * errors. Call draftErrors first to show the person what to fix.
 */
export function bodyOf(draft: FundsDraft): SaveFundsWorksheetBody | null {
  const rate = amountOrNull(draft.rate);
  const parsed = SaveFundsWorksheetBodySchema.safeParse({
    partnerCount: draft.partnerCount,
    childCount: childCountOrNull(draft.childCount),
    tuitionFirstYearAudMinor: amountOrNull(draft.tuition),
    travelAudMinor: amountOrNull(draft.travel),
    evidence: draft.evidence.map((line) => ({
      documentId: line.documentId,
      amountMinor: amountOrNull(line.amount),
      currency: line.currency,
    })),
    ...(rate !== null && rate > 0 && draft.ratedOn
      ? { exchangeRate: { nprMinorPerAud: rate, ratedOn: draft.ratedOn } }
      : {}),
  });
  return parsed.success ? parsed.data : null;
}
