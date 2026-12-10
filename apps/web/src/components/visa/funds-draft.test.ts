import { describe, expect, it } from 'vitest';
import { bodyOf, draftErrors, draftOf, type FundsDraft } from './funds-draft';

const TODAY = '2026-12-07';
const DOCUMENT = '00000000000000000000f101';

function draft(overrides: Partial<FundsDraft> = {}): FundsDraft {
  return {
    partnerCount: 0,
    childCount: '0',
    tuition: '100.00',
    travel: '0',
    evidence: [],
    rate: '',
    ratedOn: '',
    ...overrides,
  };
}

describe('funds worksheet draft', () => {
  it.each([
    ['-1', true],
    ['1.5', true],
    ['21', true],
    ['20', false],
    ['0', false],
  ])('child count "%s" is refused: %s', (childCount, refused) => {
    expect(draftErrors(draft({ childCount }), TODAY).childCount !== undefined).toBe(refused);
  });

  it('refuses the same document on two lines', () => {
    const line = { documentId: DOCUMENT, amount: '1', currency: 'AUD' as const };
    const errors = draftErrors(
      draft({
        evidence: [
          { key: 1, ...line },
          { key: 2, ...line },
        ],
      }),
      TODAY,
    );
    expect(errors.lines?.[2]?.document).toMatch(/already on the worksheet/);
    expect(errors.lines?.[1]).toBeUndefined();
  });

  it('needs a rate and its date only when there is NPR evidence', () => {
    const npr = { key: 1, documentId: DOCUMENT, amount: '1', currency: 'NPR' as const };
    expect(draftErrors(draft(), TODAY).rate).toBeUndefined();
    expect(draftErrors(draft({ evidence: [npr] }), TODAY)).toMatchObject({
      rate: expect.any(String) as unknown,
      ratedOn: expect.any(String) as unknown,
    });
  });

  it('refuses a rate read after today', () => {
    expect(draftErrors(draft({ rate: '100', ratedOn: '2026-12-08' }), TODAY).ratedOn).toBeDefined();
  });

  it('reads a saved worksheet back to the same body', () => {
    const saved = {
      pack: { code: 'au', version: '0.2.0' },
      figures: [],
      partnerCount: 1,
      childCount: 2,
      tuitionFirstYearAudMinor: 1_500_050,
      travelAudMinor: 0,
      evidence: [{ documentId: DOCUMENT, amountMinor: 120_000_000, currency: 'NPR' as const }],
      exchangeRate: { nprMinorPerAud: 10_025, ratedOn: '2026-12-01' },
      result: {
        required: { components: [], totalAudMinor: 0 },
        evidence: { audMinor: 0, nprMinor: 0, nprAsAudMinor: 0, totalAudMinor: 0 },
        shortfallAudMinor: 0,
        status: 'covered' as const,
      },
      savedBy: null,
      savedAt: '2026-12-01T10:00:00.000Z',
    };
    expect(bodyOf(draftOf(saved))).toEqual({
      partnerCount: 1,
      childCount: 2,
      tuitionFirstYearAudMinor: 1_500_050,
      travelAudMinor: 0,
      evidence: [{ documentId: DOCUMENT, amountMinor: 120_000_000, currency: 'NPR' }],
      exchangeRate: { nprMinorPerAud: 10_025, ratedOn: '2026-12-01' },
    });
  });
});
