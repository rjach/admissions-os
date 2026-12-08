import { describe, expect, it } from 'vitest';
import { formatIntake, formatMoney } from './format';

describe('formatMoney', () => {
  it.each([
    [0, 'NPR', 'NPR 0.00'],
    [5, 'NPR', 'NPR 0.05'],
    [120_000_000, 'NPR', 'NPR 12,00,000.00'],
    [1_234_550, 'AUD', 'AUD 12,345.50'],
    [99, 'NPR', 'NPR 0.99'],
  ])('shows %i minor units of %s as "%s"', (minor, currency, text) => {
    expect(formatMoney(minor, currency)).toBe(text);
  });
});

describe('formatIntake', () => {
  it('names the month and year', () => {
    expect(formatIntake('2027-02')).toBe('February 2027');
  });

  it('leaves anything that is not a month as it is', () => {
    expect(formatIntake('soon')).toBe('soon');
  });
});
