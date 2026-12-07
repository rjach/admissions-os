import { describe, expect, it } from 'vitest';
import {
  formatMoney,
  formatRate,
  minorToDecimalText,
  parseMoneyToMinor,
  type MoneyParse,
} from './money';

describe('parseMoneyToMinor', () => {
  it.each<[string, MoneyParse]>([
    ['0', { ok: true, minor: 0 }],
    ['0.00', { ok: true, minor: 0 }],
    ['1', { ok: true, minor: 100 }],
    ['1.5', { ok: true, minor: 150 }],
    ['1.05', { ok: true, minor: 105 }],
    ['12345', { ok: true, minor: 1_234_500 }],
    ['12,345.50', { ok: true, minor: 1_234_550 }],
    ['12,00,000', { ok: true, minor: 120_000_000 }],
    [' 1 200 000 ', { ok: true, minor: 120_000_000 }],
    ['007.10', { ok: true, minor: 710 }],
    ['12.', { ok: true, minor: 1200 }],
    ['0.1', { ok: true, minor: 10 }],
    ['0.29', { ok: true, minor: 29 }],
    ['9999999999999.99', { ok: true, minor: 999_999_999_999_999 }],
  ])('reads "%s" as minor units', (text, expected) => {
    expect(parseMoneyToMinor(text)).toEqual(expected);
  });

  it.each<[string, MoneyParse]>([
    ['', { ok: false, reason: 'empty' }],
    ['   ', { ok: false, reason: 'empty' }],
    ['-10', { ok: false, reason: 'format' }],
    ['1e5', { ok: false, reason: 'format' }],
    ['.50', { ok: false, reason: 'format' }],
    ['AUD 10', { ok: false, reason: 'format' }],
    ['1.2.3', { ok: false, reason: 'format' }],
    [',100', { ok: false, reason: 'format' }],
    ['1.005', { ok: false, reason: 'decimals' }],
    ['10000000000000', { ok: false, reason: 'too_large' }],
  ])('refuses "%s"', (text, expected) => {
    expect(parseMoneyToMinor(text)).toEqual(expected);
  });

  it('never rounds through a float: 0.29 stays 29 minor units', () => {
    // 0.29 * 100 is 28.999999999999996 in floating point.
    expect(parseMoneyToMinor('0.29')).toEqual({ ok: true, minor: 29 });
  });
});

describe('minorToDecimalText', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [150, '1.50'],
    [1_234_550, '12345.50'],
  ])('writes %i as "%s", which reads back the same', (minor, text) => {
    expect(minorToDecimalText(minor)).toBe(text);
    expect(parseMoneyToMinor(text)).toEqual({ ok: true, minor });
  });
});

describe('formatMoney', () => {
  it.each([
    [1_234_500, 'AUD', 'AUD 12,345.00'],
    [0, 'AUD', 'AUD 0.00'],
    [120_000_000, 'NPR', 'NPR 12,00,000.00'],
    [105, 'NPR', 'NPR 1.05'],
  ])('shows %i %s as "%s"', (minor, currency, shown) => {
    expect(formatMoney(minor, currency)).toBe(shown);
  });
});

describe('formatRate', () => {
  it('shows paisa per AUD as a sentence', () => {
    expect(formatRate(8853)).toBe('1 AUD = 88.53 NPR');
  });
});
