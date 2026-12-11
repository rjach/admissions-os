import { describe, expect, it } from 'vitest';
import {
  DraftPlatformInvoiceBodySchema,
  formatPlatformDocumentNumber,
  isFiscalYearLabel,
  nextFiscalYearLabel,
  platformAmountDueMinor,
  platformBranchPriceMinor,
  platformCoveredByPayments,
  platformCreditRoomMinor,
  platformOutstandingMinor,
  platformPaymentStatusAfterPayment,
  pricePlatformLines,
  splitPlatformCredit,
} from './billing';

const RATE_13 = 1300;

describe('pricePlatformLines', () => {
  it.each([
    ['one branch, one month', [{ quantity: 1, unitAmountMinor: 500_000 }], 500_000, 65_000],
    ['three branches', [{ quantity: 3, unitAmountMinor: 500_000 }], 1_500_000, 195_000],
    // 13 % of 1 paisa is 0.13: rounds down. 13 % of 4 paisa is 0.52: rounds up.
    [
      'rounds each line half up',
      [
        { quantity: 1, unitAmountMinor: 1 },
        { quantity: 1, unitAmountMinor: 4 },
      ],
      5,
      1,
    ],
    ['a free line', [{ quantity: 2, unitAmountMinor: 0 }], 0, 0],
  ])('%s', (_label, lines, subtotal, vat) => {
    const priced = pricePlatformLines(
      lines.map((line) => ({ ...line, description: 'Synthetic line' })),
      RATE_13,
    );
    expect(priced.subtotalMinor).toBe(subtotal);
    expect(priced.vatMinor).toBe(vat);
    expect(priced.totalMinor).toBe(subtotal + vat);
  });

  it('prices each line from its quantity and unit amount', () => {
    const priced = pricePlatformLines(
      [{ description: 'Synthetic', quantity: 3, unitAmountMinor: 333 }],
      RATE_13,
    );
    expect(priced.lines[0]).toMatchObject({ amountMinor: 999, vatMinor: 130 });
  });
});

describe('platformBranchPriceMinor', () => {
  const PLAN_PRICE = 500_000;
  const CUSTOM_PRICE = 400_000;
  const ON = new Date('2027-01-10T00:00:00.000Z');

  it.each([
    ['no custom price', null, null, PLAN_PRICE],
    ['a custom price ending after the day', CUSTOM_PRICE, '2027-02-01T00:00:00.000Z', CUSTOM_PRICE],
    ['a custom price ending on the day', CUSTOM_PRICE, '2027-01-10T00:00:00.000Z', PLAN_PRICE],
    ['a custom price that has ended', CUSTOM_PRICE, '2027-01-01T00:00:00.000Z', PLAN_PRICE],
    ['a custom price with no end date', CUSTOM_PRICE, null, PLAN_PRICE],
  ])('uses the right price with %s', (_label, customPrice, endsAt, expected) => {
    expect(
      platformBranchPriceMinor(
        PLAN_PRICE,
        {
          customPriceMinorUnits: customPrice,
          customPriceEndsAt: endsAt === null ? null : new Date(endsAt),
        },
        ON,
      ),
    ).toBe(expected);
  });
});

describe('amounts due, outstanding and credit room', () => {
  it.each([
    // total, credited, received, due, outstanding, room, covered
    [113_000, 0, 0, 113_000, 113_000, 113_000, false],
    [113_000, 0, 50_000, 113_000, 63_000, 113_000, false],
    [113_000, 0, 113_000, 113_000, 0, 113_000, true],
    [113_000, 13_000, 100_000, 100_000, 0, 100_000, true],
    [113_000, 113_000, 0, 0, 0, 0, true],
    // Paid, then credited: nothing outstanding, money owed back outside the product.
    [113_000, 13_000, 113_000, 100_000, 0, 100_000, true],
    [0, 0, 0, 0, 0, 0, true],
  ])(
    'total %i, credited %i, received %i',
    (total, credited, received, due, outstanding, room, covered) => {
      expect(platformAmountDueMinor(total, credited)).toBe(due);
      expect(platformOutstandingMinor(total, credited, received)).toBe(outstanding);
      expect(platformCreditRoomMinor(total, credited)).toBe(room);
      expect(platformCoveredByPayments(total, credited, received)).toBe(covered);
    },
  );

  it('is part paid once anything is received, never paid by itself', () => {
    expect(platformPaymentStatusAfterPayment(0)).toBe('unpaid');
    expect(platformPaymentStatusAfterPayment(1)).toBe('part_paid');
    expect(platformPaymentStatusAfterPayment(113_000)).toBe('part_paid');
  });
});

describe('splitPlatformCredit', () => {
  const invoice = { vatMinor: 195_001, totalMinor: 1_695_001 };

  it('gives back exactly the invoice VAT for a credit of the whole invoice', () => {
    expect(splitPlatformCredit(invoice.totalMinor, invoice)).toEqual({
      subtotalMinor: 1_500_000,
      vatMinor: 195_001,
    });
  });

  it.each([
    [113_000, { vatMinor: 13_000, totalMinor: 113_000 }, 100_000, 13_000],
    [56_500, { vatMinor: 13_000, totalMinor: 113_000 }, 50_000, 6_500],
    // 1 paisa of a 13 % invoice: VAT 0.115, rounds down.
    [1, { vatMinor: 13_000, totalMinor: 113_000 }, 1, 0],
    // No VAT on the invoice: none on the credit.
    [5_000, { vatMinor: 0, totalMinor: 10_000 }, 5_000, 0],
  ])('splits %i in the invoice proportion', (credit, source, subtotal, vat) => {
    expect(splitPlatformCredit(credit, source)).toEqual({ subtotalMinor: subtotal, vatMinor: vat });
  });
});

describe('fiscal years and numbers', () => {
  it.each([
    ['2083/84', true],
    ['2099/00', true],
    ['2083/85', false],
    ['2083-84', false],
    ['83/84', false],
    ['2083/84 ', false],
  ])('%s is a fiscal year label: %s', (label, expected) => {
    expect(isFiscalYearLabel(label)).toBe(expected);
  });

  it.each([
    ['2083/84', '2084/85'],
    ['2098/99', '2099/00'],
    ['2099/00', '2100/01'],
  ])('the fiscal year after %s is %s', (label, next) => {
    expect(nextFiscalYearLabel(label)).toBe(next);
  });

  it('has no next year for something that is not a label', () => {
    expect(nextFiscalYearLabel('2083-84')).toBeNull();
  });

  it('numbers invoices and credit notes in their own series per year', () => {
    expect(formatPlatformDocumentNumber('invoice', '2083/84', 1)).toBe('AOS-2083/84-000001');
    expect(formatPlatformDocumentNumber('credit_note', '2083/84', 12)).toBe(
      'AOS-CN-2083/84-000012',
    );
  });
});

describe('DraftPlatformInvoiceBodySchema', () => {
  const base = {
    periodStart: '2027-01-01',
    periodEnd: '2027-01-31',
    planLine: true,
    lines: [],
    reason: 'Monthly invoice',
  };

  it('accepts a plan line alone', () => {
    expect(DraftPlatformInvoiceBodySchema.safeParse(base).success).toBe(true);
  });

  it('refuses a draft with nothing on it', () => {
    expect(DraftPlatformInvoiceBodySchema.safeParse({ ...base, planLine: false }).success).toBe(
      false,
    );
  });

  it('refuses a period that ends before it starts', () => {
    expect(
      DraftPlatformInvoiceBodySchema.safeParse({ ...base, periodEnd: '2026-12-31' }).success,
    ).toBe(false);
  });

  it('refuses an organisation ID in the body', () => {
    expect(
      DraftPlatformInvoiceBodySchema.safeParse({ ...base, orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa' })
        .success,
    ).toBe(false);
  });
});
