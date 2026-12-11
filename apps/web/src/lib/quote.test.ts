import type { FeeScheduleItem } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { quoteFeeLines, quoteTotals, readCost } from './quote';

const ITEM: FeeScheduleItem = {
  id: '00000000000000000000a604',
  name: 'Synthetic fee',
  description: null,
  amountMinor: 1005,
  currency: 'NPR',
  vatApplies: true,
  refusalRefundBps: 0,
  status: 'active',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('quoteFeeLines', () => {
  it.each([
    ['rounds VAT half up to the paisa', true, 1000, 101],
    ['adds no VAT to a fee that does not charge it', false, 1000, 0],
    ['adds no VAT without a rate', true, null, 0],
  ])('%s', (_name, vatApplies, rate, vatMinor) => {
    expect(quoteFeeLines([{ ...ITEM, vatApplies }], rate)[0]?.vatMinor).toBe(vatMinor);
  });
});

describe('quoteTotals', () => {
  it('keeps each currency apart', () => {
    const totals = quoteTotals(quoteFeeLines([ITEM], 1000), [
      { label: 'Synthetic NPR cost', amountMinor: 200, currency: 'NPR', note: '' },
      { label: 'Synthetic AUD cost', amountMinor: 300, currency: 'AUD', note: '' },
    ]);
    expect(totals).toEqual([
      { currency: 'NPR', amountMinor: 1306 },
      { currency: 'AUD', amountMinor: 300 },
    ]);
  });

  it('has no total when nothing is chosen', () => {
    expect(quoteTotals([], [])).toEqual([]);
  });
});

describe('readCost', () => {
  it.each([
    ['', { amountMinor: null }],
    ['0', { amountMinor: null }],
    ['12,500.50', { amountMinor: 1_250_050 }],
    ['about 500', { error: 'Write the amount, such as 25000.' }],
    ['-5', { error: 'Write the amount, such as 25000.' }],
    ['9999999999', { error: 'This amount is too large.' }],
  ])('reads "%s"', (text, expected) => {
    expect(readCost(text)).toEqual(expected);
  });
});
