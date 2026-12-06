import { describe, expect, it } from 'vitest';
import { parseCount, parseDecimalTenThousandths, parseWholeAmount } from './amounts';
import { commissionAtStake, untrackedAreas } from './commission';
import { convertAudToNpr, fundsWorksheet } from './funds';
import { SELF_CHECK_QUESTIONS, selfCheckResult } from './self-check';
import { countWords } from './word-count';

describe('parseWholeAmount', () => {
  it.each([
    ['45000', 4_500_000],
    ['45,000', 4_500_000],
    [' 1 200 ', 120_000],
    ['0', 0],
  ])('reads %s as %i minor units', (text, expected) => {
    expect(parseWholeAmount(text)).toBe(expected);
  });

  it.each(['', '-5', '12.50', 'abc', '1234567890'])('refuses %j', (text) => {
    expect(parseWholeAmount(text)).toBeUndefined();
  });
});

describe('parseCount', () => {
  it('reads a count up to the maximum', () => {
    expect(parseCount('3', 10)).toBe(3);
  });

  it('refuses a count over the maximum', () => {
    expect(parseCount('11', 10)).toBeUndefined();
  });
});

describe('parseDecimalTenThousandths', () => {
  it.each([
    ['91', 910_000],
    ['91.25', 912_500],
    ['0.0001', 1],
    ['12.5', 125_000],
  ])('reads %s as %i', (text, expected) => {
    expect(parseDecimalTenThousandths(text)).toBe(expected);
  });

  it.each(['', '1.23456', '-1', '1e3'])('refuses %j', (text) => {
    expect(parseDecimalTenThousandths(text)).toBeUndefined();
  });
});

const syntheticLivingCosts = {
  student: { amountMinor: 1_000_000, currency: 'AUD' },
  partner: { amountMinor: 400_000, currency: 'AUD' },
  child: { amountMinor: 150_000, currency: 'AUD' },
};

describe('fundsWorksheet', () => {
  it('adds the course fee, the student living cost and travel', () => {
    const worksheet = fundsWorksheet(
      { courseFeeMinor: 3_000_000, travelMinor: 200_000, includePartner: false, children: 0 },
      syntheticLivingCosts,
    );
    expect(worksheet.lines.map((line) => line.kind)).toEqual([
      'course',
      'living_student',
      'travel',
    ]);
    expect(worksheet.totalMinor).toBe(4_200_000);
  });

  it('adds a partner and each child when included', () => {
    const worksheet = fundsWorksheet(
      { courseFeeMinor: 0, travelMinor: 0, includePartner: true, children: 2 },
      syntheticLivingCosts,
    );
    expect(worksheet.totalMinor).toBe(1_000_000 + 400_000 + 2 * 150_000);
    expect(worksheet.lines.find((line) => line.kind === 'living_child')?.quantity).toBe(2);
  });

  it('refuses to add a figure in another currency', () => {
    expect(() =>
      fundsWorksheet(
        { courseFeeMinor: 0, travelMinor: 0, includePartner: false, children: 0 },
        { ...syntheticLivingCosts, student: { amountMinor: 1, currency: 'NPR' } },
      ),
    ).toThrow('adds AUD only');
  });
});

describe('convertAudToNpr', () => {
  it.each([
    [10_000, 912_500, 912_500],
    [1, 912_500, 91],
    [0, 912_500, 0],
  ])('converts %i AUD minor units at %i to %i NPR minor units', (aud, rate, npr) => {
    expect(convertAudToNpr(aud, rate)).toBe(npr);
  });
});

describe('commissionAtStake', () => {
  it('multiplies students, average tuition and rate', () => {
    expect(
      commissionAtStake({
        studentsEnrolled: 40,
        averageTuitionMinor: 3_000_000,
        ratePercentTenThousandths: 150_000,
      }),
    ).toBe(18_000_000);
  });

  it('handles a fractional rate', () => {
    expect(
      commissionAtStake({
        studentsEnrolled: 1,
        averageTuitionMinor: 1_000_000,
        ratePercentTenThousandths: 125_000,
      }),
    ).toBe(125_000);
  });

  it('is zero with no students', () => {
    expect(
      commissionAtStake({
        studentsEnrolled: 0,
        averageTuitionMinor: 1_000_000,
        ratePercentTenThousandths: 150_000,
      }),
    ).toBe(0);
  });
});

describe('untrackedAreas', () => {
  it('lists the areas the office does not track, in order', () => {
    const areas = untrackedAreas(new Set(['deferrals', 'scholarships']));
    expect(areas.map((area) => area.id)).toEqual(['withdrawals', 'continuing', 'short_payments']);
  });
});

describe('selfCheckResult', () => {
  it('has twenty questions', () => {
    expect(SELF_CHECK_QUESTIONS).toHaveLength(20);
  });

  it('lists a gap for each rule with a no or not-sure answer', () => {
    const result = selfCheckResult({
      'licence-current': 'yes',
      'licence-renewal': 'unsure',
      deposit: 'no',
      'fees-no-cash': 'yes',
    });
    expect(result.answered).toBe(4);
    expect(result.gaps.map((gap) => gap.ruleCode)).toEqual(['np.licence', 'np.deposit']);
    expect(result.gaps[0]?.questions.map((entry) => entry.answer)).toEqual(['unsure']);
  });

  it('shows no gaps when nothing is answered', () => {
    expect(selfCheckResult({})).toEqual({ answered: 0, total: 20, gaps: [] });
  });
});

describe('countWords', () => {
  it.each([
    ['', 0],
    ['   ', 0],
    ['I want to study nursing.', 5],
    ['one\ntwo\tthree', 3],
    ['म नर्सिङ पढ्न चाहन्छु', 4],
  ])('counts %j as %i words', (text, expected) => {
    expect(countWords(text)).toBe(expected);
  });
});
