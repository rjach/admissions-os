import { describe, expect, it } from 'vitest';
import {
  formatBasisPoints,
  formatDate,
  formatDay,
  formatMoney,
  formatTime,
  label,
  minorToAmountText,
  parseAmountToMinor,
} from './format';

describe('formatMoney', () => {
  it('shows rupees with lakh grouping from paisa', () => {
    expect(formatMoney(240_000_000, 'NPR')).toContain('24,00,000');
  });

  it('shows dollars from cents', () => {
    expect(formatMoney(19_900, 'USD')).toBe('$199.00');
  });

  it('shows zero', () => {
    expect(formatMoney(0, 'USD')).toBe('$0.00');
  });
});

describe('formatDate', () => {
  it('shows the UTC calendar date', () => {
    expect(formatDate('2027-01-31T00:00:00.000Z')).toBe('31 Jan 2027');
  });
});

describe('label', () => {
  it('turns a code into words and leaves an unknown code as it is', () => {
    expect([label('next_billing_date'), label('ai.x')]).toEqual(['Next billing date', 'ai.x']);
  });
});

describe('formatDay', () => {
  const now = new Date('2026-12-06T09:00:00.000Z');

  it.each([
    ['2026-12-06T01:00:00.000Z', 'Today'],
    ['2026-12-05T23:59:00.000Z', 'Yesterday'],
    ['2026-12-01T12:00:00.000Z', 'Tuesday 1 December 2026'],
  ])('names the UTC day of %s as %s', (iso, expected) => {
    expect(formatDay(iso, now).replace(',', '')).toBe(expected);
  });
});

describe('formatTime', () => {
  it('shows UTC hours and minutes and says so', () => {
    expect(formatTime('2026-12-06T14:05:00.000Z')).toBe('14:05 UTC');
  });
});

describe('parseAmountToMinor', () => {
  it.each([
    ['12000', 1_200_000],
    ['12,000.5', 1_200_050],
    ['0.29', 29],
    ['0', 0],
    [' 1 500.05 ', 150_005],
  ])('reads %s as %i paisa', (text, minor) => {
    expect(parseAmountToMinor(text)).toBe(minor);
  });

  it.each(['', 'abc', '1.234', '-5', '1e3', '12.'])('refuses %s', (text) => {
    expect(parseAmountToMinor(text)).toBeNull();
  });
});

describe('minorToAmountText', () => {
  it.each([
    [1_200_000, '12000'],
    [1_200_050, '12000.50'],
    [5, '0.05'],
  ])('writes %i paisa as %s', (minor, text) => {
    expect(minorToAmountText(minor)).toBe(text);
  });
});

describe('formatBasisPoints', () => {
  it.each([
    [1300, '13%'],
    [1250, '12.5%'],
    [5, '0.05%'],
  ])('writes %i basis points as %s', (basisPoints, text) => {
    expect(formatBasisPoints(basisPoints)).toBe(text);
  });
});
