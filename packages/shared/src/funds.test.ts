import { describe, expect, it } from 'vitest';
import {
  calculateFunds,
  nprToAudMinorRoundedDown,
  SaveFundsWorksheetBodySchema,
  type FundsInput,
} from './funds';

// Synthetic figures, not the pack's: these tests are about the arithmetic.
const FIGURES: FundsInput['figures'] = {
  student: { amountMinor: 1_000_000, currency: 'AUD' },
  partner: { amountMinor: 300_000, currency: 'AUD' },
  child: { amountMinor: 100_000, currency: 'AUD' },
};

function input(overrides: Partial<FundsInput> = {}): FundsInput {
  return {
    figures: FIGURES,
    partnerCount: 0,
    childCount: 0,
    tuitionFirstYearAudMinor: 0,
    travelAudMinor: 0,
    evidence: [],
    exchangeRate: null,
    ...overrides,
  };
}

function resultOf(value: FundsInput) {
  const calculation = calculateFunds(value);
  if (!calculation.ok) throw new Error(calculation.reason);
  return calculation.result;
}

describe('nprToAudMinorRoundedDown', () => {
  it.each<[string, number, number, number]>([
    ['zero', 0, 8853, 0],
    ['an exact conversion', 885_300, 8853, 10_000],
    ['a remainder rounds down, never up', 885_399, 8853, 10_001],
    ['one paisa short of a cent rounds to the cent below', 8852, 8853, 99],
    ['a rate of one rupee', 12_345, 100, 12_345],
    ['a large amount stays exact', 900_000_000_000, 8853, 10_166_045_408],
  ])('%s', (_label, nprMinor, rate, audMinor) => {
    expect(nprToAudMinorRoundedDown(nprMinor, rate)).toBe(audMinor);
  });
});

describe('calculateFunds: required total', () => {
  it.each<[string, Partial<FundsInput>, number]>([
    ['student living cost only', {}, 1_000_000],
    ['with a partner', { partnerCount: 1 }, 1_300_000],
    ['with two children', { childCount: 2 }, 1_200_000],
    [
      'with tuition and travel',
      { tuitionFirstYearAudMinor: 2_500_000, travelAudMinor: 200_000 },
      3_700_000,
    ],
  ])('%s', (_label, change, total) => {
    expect(resultOf(input(change)).required.totalAudMinor).toBe(total);
  });

  it('lists every component, zero ones included', () => {
    const { components } = resultOf(input({ childCount: 1 })).required;
    expect(components).toEqual([
      { component: 'living_student', amountMinor: 1_000_000 },
      { component: 'living_partner', amountMinor: 0 },
      { component: 'living_child', amountMinor: 100_000 },
      { component: 'tuition_first_year', amountMinor: 0 },
      { component: 'travel', amountMinor: 0 },
    ]);
  });

  it('refuses a pack figure in another currency instead of adding it', () => {
    const calculation = calculateFunds(
      input({ figures: { ...FIGURES, child: { amountMinor: 1, currency: 'NPR' } } }),
    );
    expect(calculation).toEqual({
      ok: false,
      reason: 'figure_not_in_required_currency',
      figure: 'child',
    });
  });
});

describe('calculateFunds: evidence and shortfall', () => {
  const RATE = { nprMinorPerAud: 8853 };

  it.each<
    [
      string,
      Partial<FundsInput>,
      { total: number | null; shortfall: number | null; status: string },
    ]
  >([
    ['no evidence at all', {}, { total: 0, shortfall: 1_000_000, status: 'shortfall' }],
    [
      'AUD evidence exactly equal to the requirement is covered',
      { evidence: [{ amountMinor: 1_000_000, currency: 'AUD' }] },
      { total: 1_000_000, shortfall: 0, status: 'covered' },
    ],
    [
      'one cent below the requirement is a shortfall of one cent',
      { evidence: [{ amountMinor: 999_999, currency: 'AUD' }] },
      { total: 999_999, shortfall: 1, status: 'shortfall' },
    ],
    [
      'more than required is covered with no negative shortfall',
      { evidence: [{ amountMinor: 5_000_000, currency: 'AUD' }] },
      { total: 5_000_000, shortfall: 0, status: 'covered' },
    ],
    [
      'NPR lines with no rate give no total',
      { evidence: [{ amountMinor: 100_000_000, currency: 'NPR' }] },
      { total: null, shortfall: null, status: 'rate_missing' },
    ],
    [
      'AUD lines only need no rate',
      { evidence: [{ amountMinor: 10, currency: 'AUD' }] },
      { total: 10, shortfall: 999_990, status: 'shortfall' },
    ],
    [
      'mixed currencies convert NPR and add it to AUD',
      {
        evidence: [
          { amountMinor: 500_000, currency: 'AUD' },
          { amountMinor: 44_265_000, currency: 'NPR' },
        ],
        exchangeRate: RATE,
      },
      { total: 1_000_000, shortfall: 0, status: 'covered' },
    ],
    [
      'NPR rounding down can leave a one-cent shortfall',
      { evidence: [{ amountMinor: 88_529_999, currency: 'NPR' }], exchangeRate: RATE },
      { total: 999_999, shortfall: 1, status: 'shortfall' },
    ],
  ])('%s', (_label, change, expected) => {
    const result = resultOf(input(change));
    expect({
      total: result.evidence.totalAudMinor,
      shortfall: result.shortfallAudMinor,
      status: result.status,
    }).toEqual(expected);
  });

  it('sums NPR lines before converting, so there is one rounding', () => {
    const result = resultOf(
      input({
        evidence: [
          { amountMinor: 4426, currency: 'NPR' },
          { amountMinor: 4427, currency: 'NPR' },
        ],
        exchangeRate: RATE,
      }),
    );
    // 8853 paisa together is exactly 1 AUD; converted one by one it would be 49 + 50 = 99 cents.
    expect(result.evidence).toEqual({
      audMinor: 0,
      nprMinor: 8853,
      nprAsAudMinor: 100,
      totalAudMinor: 100,
    });
  });
});

describe('SaveFundsWorksheetBodySchema', () => {
  const base = {
    partnerCount: 0,
    childCount: 0,
    tuitionFirstYearAudMinor: 0,
    travelAudMinor: 0,
    evidence: [],
  };
  const line = { documentId: 'a'.repeat(24), amountMinor: 1, currency: 'AUD' };

  it.each<[string, Record<string, unknown>]>([
    ['a fractional amount', { tuitionFirstYearAudMinor: 1.5 }],
    ['a negative amount', { travelAudMinor: -1 }],
    ['the same document twice', { evidence: [line, line] }],
    ['an unknown currency', { evidence: [{ ...line, currency: 'USD' }] }],
    ['a zero rate', { exchangeRate: { nprMinorPerAud: 0, ratedOn: '2026-12-01' } }],
    ['two partners', { partnerCount: 2 }],
  ])('refuses %s', (_label, change) => {
    expect(SaveFundsWorksheetBodySchema.safeParse({ ...base, ...change }).success).toBe(false);
  });

  it('accepts a worksheet with no evidence yet', () => {
    expect(SaveFundsWorksheetBodySchema.safeParse(base).success).toBe(true);
  });
});
