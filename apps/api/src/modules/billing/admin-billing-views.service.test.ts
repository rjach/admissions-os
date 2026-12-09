import { describe, expect, it } from 'vitest';
import { dodoMismatchOf, type DodoComparison } from './admin-billing-views.service';

const matching: DodoComparison = {
  billingRail: 'dodo',
  dodoStatus: 'active',
  dodoProductId: 'pdt_synthetic_000',
  dodoQuantity: 2,
  dodoAmountMinor: 9_800,
  expectedProductId: 'pdt_synthetic_000',
  expectedUnitPriceMinor: 4_900,
};

describe('dodoMismatchOf', () => {
  it.each([
    ['Dodo bills what we expect', matching, []],
    ['the NPR rail', { ...matching, billingRail: 'npr' as const, dodoProductId: null }, []],
    ['Dodo has told us nothing yet', { ...matching, dodoStatus: null, dodoProductId: null }, []],
    ['another product', { ...matching, dodoProductId: 'pdt_synthetic_999' }, ['plan']],
    ['another amount', { ...matching, dodoAmountMinor: 4_900 }, ['price']],
    ['another branch count', { ...matching, dodoQuantity: 3 }, ['price']],
    ['a plan with no Dodo product', { ...matching, expectedProductId: null }, ['plan']],
    [
      'both product and amount',
      { ...matching, dodoProductId: 'pdt_synthetic_999', dodoAmountMinor: 1 },
      ['plan', 'price'],
    ],
  ])('when %s', (_label, comparison, reasons) => {
    expect(dodoMismatchOf(comparison)).toEqual(reasons);
  });
});
