import { multiplyByTenThousandths } from './amounts';

export interface FundsAmount {
  amountMinor: number;
  currency: string;
}

/** The yearly living-cost amounts, read from the Australia pack by the page. */
export interface LivingCostFigures {
  student: FundsAmount;
  partner: FundsAmount;
  child: FundsAmount;
}

export interface FundsInput {
  /** First-year course fee from the offer, in AUD minor units. */
  courseFeeMinor: number;
  /** Travel costs the person expects, in AUD minor units. */
  travelMinor: number;
  includePartner: boolean;
  children: number;
}

export type FundsLineKind =
  'course' | 'travel' | 'living_student' | 'living_partner' | 'living_child';

export interface FundsLine {
  kind: FundsLineKind;
  /** How many times the yearly amount is counted (children). */
  quantity: number;
  amountMinor: number;
}

export interface FundsWorksheet {
  currency: 'AUD';
  lines: FundsLine[];
  totalMinor: number;
}

const WORKSHEET_CURRENCY = 'AUD';

function audOnly(amount: FundsAmount, name: string): number {
  if (amount.currency !== WORKSHEET_CURRENCY) {
    throw new Error(`Living cost ${name} is in ${amount.currency}; the worksheet adds AUD only`);
  }
  return amount.amountMinor;
}

/**
 * Adds the amounts a person entered to the yearly living costs from the pack.
 * It is arithmetic only: it says nothing about whether a visa will be granted.
 *
 * @param input - the person's own amounts and family choices
 * @param figures - the living-cost figures from the Australia pack
 * @returns each line and the total, in AUD minor units
 * @throws when a pack figure is not in AUD, so currencies are never added together
 */
export function fundsWorksheet(input: FundsInput, figures: LivingCostFigures): FundsWorksheet {
  const lines: FundsLine[] = [
    { kind: 'course', quantity: 1, amountMinor: input.courseFeeMinor },
    { kind: 'living_student', quantity: 1, amountMinor: audOnly(figures.student, 'student') },
  ];
  if (input.includePartner) {
    lines.push({
      kind: 'living_partner',
      quantity: 1,
      amountMinor: audOnly(figures.partner, 'partner'),
    });
  }
  if (input.children > 0) {
    lines.push({
      kind: 'living_child',
      quantity: input.children,
      amountMinor: audOnly(figures.child, 'child') * input.children,
    });
  }
  lines.push({ kind: 'travel', quantity: 1, amountMinor: input.travelMinor });

  const totalMinor = lines.reduce((sum, line) => sum + line.amountMinor, 0);
  return { currency: WORKSHEET_CURRENCY, lines, totalMinor };
}

/**
 * Converts the AUD total to NPR at a rate the person entered.
 *
 * @param audMinor - AUD minor units
 * @param nprPerAudTenThousandths - rupees per dollar, in ten-thousandths (91.25 is 912500)
 * @returns NPR minor units
 */
export function convertAudToNpr(audMinor: number, nprPerAudTenThousandths: number): number {
  return multiplyByTenThousandths(audMinor, nprPerAudTenThousandths);
}
