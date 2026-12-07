import { describe, expect, it } from 'vitest';
import { csvCell, formatMinorAmount, toCsv } from './csv';

describe('csvCell', () => {
  it.each([
    ['=HYPERLINK("http://synthetic.invalid")', `"'=HYPERLINK(""http://synthetic.invalid"")"`],
    ['+SYNTH', "'+SYNTH"],
    ['-SYNTH', "'-SYNTH"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tSYNTH', "'\tSYNTH"],
    ['\rSYNTH', `"'\rSYNTH"`],
  ])('makes %j text, not a formula', (value, written) => {
    expect(csvCell(value)).toBe(written);
  });

  it.each([
    ['Synthetic Student Zero', 'Synthetic Student Zero'],
    ['Synthetic, Bank', '"Synthetic, Bank"'],
    ['A "quoted" word', '"A ""quoted"" word"'],
    ['two\nlines', '"two\nlines"'],
    ['a=b', 'a=b'],
    ['', ''],
  ])('writes %j as %j', (value, written) => {
    expect(csvCell(value)).toBe(written);
  });

  it('writes numbers as they are, negative ones included', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(0)).toBe('0');
  });

  it('writes nothing for a missing value', () => {
    expect(csvCell(null)).toBe('');
  });
});

describe('toCsv', () => {
  it('joins cells with commas and rows with CRLF, after a byte order mark', () => {
    expect(toCsv([['a', 1], [], ['-b', null]])).toBe("﻿a,1\r\n\r\n'-b,\r\n");
  });
});

describe('formatMinorAmount', () => {
  it.each([
    [123456, 'NPR', '1234.56'],
    [5, 'AUD', '0.05'],
    [0, 'NPR', '0.00'],
    [100, 'USD', '1.00'],
    [1500, 'JPY', '1500'],
  ])('writes %i %s as %s', (amount, currency, written) => {
    expect(formatMinorAmount(amount, currency)).toBe(written);
  });
});
