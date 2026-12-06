import { describe, expect, it } from 'vitest';
import { buildChecklist } from './checklist';
import { type Corridor, packReviewStatus, resolveCorridor } from './corridor';
import { type StudentFacts } from './facts';
import { type PackLibrary, parsePackLibrary } from './library';
import { syntheticTree, toDirectories } from './test/synthetic-packs';

function syntheticLibrary(): PackLibrary {
  const result = parsePackLibrary(toDirectories(syntheticTree()));
  if (!result.ok) throw new Error(`synthetic tree is invalid: ${JSON.stringify(result.issues)}`);
  return result.library;
}

function syntheticCorridor(): Corridor {
  const result = resolveCorridor(syntheticLibrary(), 'xs', 'xd');
  if (!result.ok) throw new Error('synthetic corridor did not resolve');
  return result.corridor;
}

function summary(facts: StudentFacts): {
  items: { documentType: string; withTranslation: boolean; ruleIds: string[] }[];
  undetermined: { ruleId: string; missingFacts: string[] }[];
} {
  const checklist = buildChecklist(syntheticCorridor(), facts);
  return {
    items: checklist.items.map((item) => ({
      documentType: item.documentType,
      withTranslation: item.withTranslation,
      ruleIds: item.reasons.map((reason) => reason.ruleId),
    })),
    undetermined: checklist.undetermined.map(({ ruleId, missingFacts }) => ({
      ruleId,
      missingFacts,
    })),
  };
}

const COMPLETE_SAVINGS_FACTS: StudentFacts = {
  'funding.route': 'savings',
  marital_status: 'single',
  'study_gap.months': 0,
  'employment.has_history': false,
};

describe('buildChecklist', () => {
  it('records the version of every pack it used', () => {
    expect(buildChecklist(syntheticCorridor(), COMPLETE_SAVINGS_FACTS).packVersions).toEqual([
      { code: 'xs', version: '1.0.0', status: 'draft' },
      { code: 'xd', version: '1.0.0', status: 'draft' },
      { code: 'xs-xd', version: '1.0.0', status: 'draft' },
    ]);
  });

  it('merges rules that require one document and keeps every reason', () => {
    const [identity] = buildChecklist(syntheticCorridor(), COMPLETE_SAVINGS_FACTS).items;
    expect(identity).toEqual({
      documentType: 'xs.identity',
      nameEn: 'Synthetic document xs.identity',
      withTranslation: true,
      reasons: [
        {
          ruleId: 'xs-identity',
          packCode: 'xs',
          reasonEn: 'Synthetic reason for xs-identity.',
          sourceIds: ['XS1'],
          retrievedOn: '2026-12-01',
          confidence: 'H',
        },
        {
          ruleId: 'xs-xd-identity-translation',
          packCode: 'xs-xd',
          reasonEn: 'Synthetic reason for xs-xd-identity-translation.',
          sourceIds: ['XSD-PRACTICE'],
          retrievedOn: '2026-12-01',
          confidence: 'L',
        },
      ],
    });
  });

  it('lists only unconditional documents when no condition is met', () => {
    expect(summary(COMPLETE_SAVINGS_FACTS)).toEqual({
      items: [
        {
          documentType: 'xs.identity',
          withTranslation: true,
          ruleIds: ['xs-identity', 'xs-xd-identity-translation'],
        },
        { documentType: 'xd.insurance', withTranslation: false, ruleIds: ['xd-insurance'] },
      ],
      undetermined: [],
    });
  });

  it('adds conditional documents whose conditions are met, with the translation the type needs', () => {
    expect(
      summary({
        'funding.route': 'mixed',
        marital_status: 'married',
        'study_gap.months': 14,
        'employment.has_history': true,
      }),
    ).toEqual({
      items: [
        {
          documentType: 'xs.identity',
          withTranslation: true,
          ruleIds: ['xs-identity', 'xs-xd-identity-translation', 'xs-xd-identity-if-married'],
        },
        { documentType: 'xd.insurance', withTranslation: false, ruleIds: ['xd-insurance'] },
        { documentType: 'xs.loan_deed', withTranslation: true, ruleIds: ['xs-xd-loan-deed'] },
        { documentType: 'xs.work_letter', withTranslation: false, ruleIds: ['xs-xd-work-letter'] },
      ],
      undetermined: [],
    });
  });

  it('lists rules over missing facts as undetermined, unless the document is required anyway', () => {
    expect(summary({})).toEqual({
      items: [
        {
          documentType: 'xs.identity',
          withTranslation: true,
          ruleIds: ['xs-identity', 'xs-xd-identity-translation'],
        },
        { documentType: 'xd.insurance', withTranslation: false, ruleIds: ['xd-insurance'] },
      ],
      undetermined: [
        { ruleId: 'xs-xd-loan-deed', missingFacts: ['funding.route'] },
        {
          ruleId: 'xs-xd-work-letter',
          missingFacts: ['study_gap.months', 'employment.has_history'],
        },
      ],
    });
  });

  it('decides a rule that one known fact already rules out', () => {
    expect(summary({ 'study_gap.months': 0 }).undetermined).toEqual([
      { ruleId: 'xs-xd-loan-deed', missingFacts: ['funding.route'] },
    ]);
  });
});

describe('resolveCorridor', () => {
  it('refuses a corridor with no overlay', () => {
    expect(resolveCorridor(syntheticLibrary(), 'xd', 'xs')).toEqual({
      ok: false,
      reason: 'unknown_corridor',
    });
  });
});

describe('packReviewStatus', () => {
  it.each([
    ['the day before the review date', '2026-12-31', false],
    ['the review date itself', '2027-01-01', false],
    ['the day after the review date', '2027-01-02', true],
  ])('on %s says past review is %s', (_when, today, isPastReview) => {
    expect(packReviewStatus(syntheticCorridor().manifests, today)).toEqual(
      ['xs', 'xd', 'xs-xd'].map((code) => ({
        code,
        version: '1.0.0',
        status: 'draft',
        nextReview: '2027-01-01',
        isPastReview,
      })),
    );
  });
});
