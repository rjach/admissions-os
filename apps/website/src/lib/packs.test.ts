import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatNprSpoken } from './format';
import { isPastReview, packFigure, packManifest, packMoney, packRule } from './packs';
import { SELF_CHECK_QUESTIONS } from './tools/self-check';

describe('country packs as the website reads them', () => {
  it('resolves every source a figure cites', () => {
    const figure = packFigure('au', 'au.living.student');
    expect(figure.sources.map((source) => source.id)).toEqual(figure.source_ids);
  });

  it('refuses a figure whose sources disagree when money is asked for', () => {
    expect(() => packMoney('np', 'np.licence_fee.branch')).toThrow('not a settled money value');
  });

  it('fails loudly on a figure code the pack does not have', () => {
    expect(() => packFigure('au', 'au.no_such_figure')).toThrow('has no figure');
  });

  it('has a Nepal pack rule for every self-check question', () => {
    for (const question of SELF_CHECK_QUESTIONS) {
      expect(packRule('np', question.ruleCode).code).toBe(question.ruleCode);
    }
  });

  it('treats a pack as past review only after its review date', () => {
    const manifest = { ...packManifest('au'), next_review: '2027-01-04' };
    expect(isPastReview(manifest, '2027-01-04')).toBe(false);
    expect(isPastReview(manifest, '2027-01-05')).toBe(true);
  });
});

describe('formatting', () => {
  it.each([
    [123_400, 'AUD', 'AUD 1,234'],
    [123_456_700, 'NPR', 'NPR 12,34,567'],
    [19_900, 'USD', 'USD 199'],
    [12_345, 'AUD', 'AUD 123.45'],
  ])('formats %i %s as %s', (amount, currency, expected) => {
    expect(formatMoney(amount, currency)).toBe(expected);
  });

  it.each([
    [120_000_000, 'Rs 12 lakh'],
    [150_000_000_0, 'Rs 1.5 crore'],
    [5_000_000, 'Rs 50,000'],
  ])('says %i paisa as %s', (amount, expected) => {
    expect(formatNprSpoken(amount)).toBe(expected);
  });

  it('writes dates in full', () => {
    expect(formatDate('2026-12-05')).toBe('5 December 2026');
  });
});
