import { describe, expect, it } from 'vitest';
import {
  type Condition,
  type RawCondition,
  compileCondition,
  evaluateCondition,
  missingFacts,
} from './conditions';
import { type StudentFacts } from './facts';

function compile(raw: RawCondition): {
  condition: Condition | undefined;
  issues: { path: string; message: string }[];
} {
  const issues: { path: string; message: string }[] = [];
  const condition = compileCondition(raw, '$.when', (path, message) => {
    issues.push({ path, message });
  });
  return { condition, issues };
}

function compiled(raw: RawCondition): Condition {
  const { condition, issues } = compile(raw);
  if (!condition) throw new Error(`test condition is invalid: ${JSON.stringify(issues)}`);
  return condition;
}

const LOAN: StudentFacts = { 'funding.route': 'loan' };
const NO_FACTS: StudentFacts = {};

describe('compileCondition', () => {
  it.each<[string, RawCondition, { path: string; message: string }]>([
    [
      'an unknown fact',
      { fact: 'student.height', op: '==', value: 1 },
      { path: '$.when.fact', message: 'unknown fact "student.height"' },
    ],
    [
      'an unknown operator',
      { fact: 'funding.route', op: 'like', value: 'loan' },
      { path: '$.when.op', message: 'unknown operator "like"' },
    ],
    [
      'an ordering operator on an enum fact',
      { fact: 'funding.route', op: '<', value: 'loan' },
      {
        path: '$.when.op',
        message: 'operator "<" does not apply to fact "funding.route" (enum)',
      },
    ],
    [
      'equality on a list fact',
      { fact: 'sponsors.income_sources', op: '==', value: 'salary' },
      {
        path: '$.when.op',
        message: 'operator "==" does not apply to fact "sponsors.income_sources" (enum_list)',
      },
    ],
    [
      'an enum value the fact does not have',
      { fact: 'funding.route', op: '==', value: 'scholarship' },
      {
        path: '$.when.value',
        message: 'value "scholarship" does not fit operator "==" on fact "funding.route"',
      },
    ],
    [
      'a negative count',
      { fact: 'study_gap.months', op: '>', value: -1 },
      {
        path: '$.when.value',
        message: 'value -1 does not fit operator ">" on fact "study_gap.months"',
      },
    ],
    [
      'a fractional count',
      { fact: 'study_gap.months', op: '>=', value: 1.5 },
      {
        path: '$.when.value',
        message: 'value 1.5 does not fit operator ">=" on fact "study_gap.months"',
      },
    ],
    [
      'a string compared with a boolean fact',
      { fact: 'offer.received', op: '==', value: 'yes' },
      {
        path: '$.when.value',
        message: 'value "yes" does not fit operator "==" on fact "offer.received"',
      },
    ],
    [
      'an empty list for in',
      { fact: 'funding.route', op: 'in', value: [] },
      {
        path: '$.when.value',
        message: 'value [] does not fit operator "in" on fact "funding.route"',
      },
    ],
    [
      'a single value for not in',
      { fact: 'funding.route', op: 'not in', value: 'loan' },
      {
        path: '$.when.value',
        message: 'value "loan" does not fit operator "not in" on fact "funding.route"',
      },
    ],
    [
      'exists with a value',
      { fact: 'funding.route', op: 'exists', value: 'loan' },
      {
        path: '$.when.value',
        message: 'value "loan" does not fit operator "exists" on fact "funding.route"',
      },
    ],
    [
      'a comparison with no value',
      { fact: 'funding.route', op: '==' },
      {
        path: '$.when.value',
        message: 'value nothing does not fit operator "==" on fact "funding.route"',
      },
    ],
    [
      'contains with an income source the registry lacks',
      { fact: 'sponsors.income_sources', op: 'contains', value: 'lottery' },
      {
        path: '$.when.value',
        message:
          'value "lottery" does not fit operator "contains" on fact "sponsors.income_sources"',
      },
    ],
  ])('rejects %s', (_name, raw, issue) => {
    expect(compile(raw)).toEqual({ condition: undefined, issues: [issue] });
  });

  it('reports the path of a problem nested inside combinators', () => {
    const raw: RawCondition = {
      all: [
        { fact: 'funding.route', op: '==', value: 'loan' },
        { not: { any: [{ fact: 'age.years', op: 'between', value: 1 }] } },
      ],
    };
    expect(compile(raw).issues).toEqual([
      { path: '$.when.all[1].not.any[0].op', message: 'unknown operator "between"' },
    ]);
  });

  it('reports every problem in a condition, not only the first', () => {
    const raw: RawCondition = {
      any: [
        { fact: 'nope', op: '==', value: 1 },
        { fact: 'funding.route', op: '==', value: 'gift' },
      ],
    };
    expect(compile(raw).issues.map((issue) => issue.path)).toEqual([
      '$.when.any[0].fact',
      '$.when.any[1].value',
    ]);
  });
});

describe('evaluateCondition on comparisons', () => {
  it.each<[string, RawCondition, StudentFacts, string]>([
    ['== matches', { fact: 'funding.route', op: '==', value: 'loan' }, LOAN, 'true'],
    ['== differs', { fact: 'funding.route', op: '==', value: 'savings' }, LOAN, 'false'],
    ['!= differs', { fact: 'funding.route', op: '!=', value: 'savings' }, LOAN, 'true'],
    ['!= matches', { fact: 'funding.route', op: '!=', value: 'loan' }, LOAN, 'false'],
    ['in listed', { fact: 'funding.route', op: 'in', value: ['loan', 'mixed'] }, LOAN, 'true'],
    ['in not listed', { fact: 'funding.route', op: 'in', value: ['savings'] }, LOAN, 'false'],
    [
      'not in not listed',
      { fact: 'funding.route', op: 'not in', value: ['savings'] },
      LOAN,
      'true',
    ],
    ['not in listed', { fact: 'funding.route', op: 'not in', value: ['loan'] }, LOAN, 'false'],
    [
      'in on a count',
      { fact: 'sponsors.count', op: 'in', value: [1, 2] },
      { 'sponsors.count': 2 },
      'true',
    ],
    ['< below', { fact: 'age.years', op: '<', value: 18 }, { 'age.years': 17 }, 'true'],
    ['< at the boundary', { fact: 'age.years', op: '<', value: 18 }, { 'age.years': 18 }, 'false'],
    ['<= at the boundary', { fact: 'age.years', op: '<=', value: 18 }, { 'age.years': 18 }, 'true'],
    ['<= above', { fact: 'age.years', op: '<=', value: 18 }, { 'age.years': 19 }, 'false'],
    ['> above', { fact: 'study_gap.months', op: '>', value: 0 }, { 'study_gap.months': 1 }, 'true'],
    [
      '> at the boundary',
      { fact: 'study_gap.months', op: '>', value: 0 },
      { 'study_gap.months': 0 },
      'false',
    ],
    [
      '>= at the boundary',
      { fact: 'study_gap.months', op: '>=', value: 12 },
      { 'study_gap.months': 12 },
      'true',
    ],
    [
      '>= below',
      { fact: 'study_gap.months', op: '>=', value: 12 },
      { 'study_gap.months': 11 },
      'false',
    ],
    [
      '== on a boolean',
      { fact: 'offer.received', op: '==', value: true },
      { 'offer.received': true },
      'true',
    ],
    [
      '== on a false boolean',
      { fact: 'offer.received', op: '==', value: true },
      { 'offer.received': false },
      'false',
    ],
    [
      'contains present',
      { fact: 'sponsors.income_sources', op: 'contains', value: 'salary' },
      { 'sponsors.income_sources': ['rental', 'salary'] },
      'true',
    ],
    [
      'contains absent',
      { fact: 'sponsors.income_sources', op: 'contains', value: 'salary' },
      { 'sponsors.income_sources': [] },
      'false',
    ],
    ['exists when present', { fact: 'funding.route', op: 'exists' }, LOAN, 'true'],
    ['exists when missing', { fact: 'funding.route', op: 'exists' }, NO_FACTS, 'false'],
  ])('%s gives %s', (_name, raw, facts, expected) => {
    expect(evaluateCondition(compiled(raw), facts)).toBe(expected);
  });

  it.each<[string, RawCondition]>([
    ['==', { fact: 'funding.route', op: '==', value: 'loan' }],
    ['!=', { fact: 'funding.route', op: '!=', value: 'loan' }],
    ['in', { fact: 'funding.route', op: 'in', value: ['loan'] }],
    ['not in', { fact: 'funding.route', op: 'not in', value: ['loan'] }],
    ['<', { fact: 'age.years', op: '<', value: 18 }],
    ['<=', { fact: 'age.years', op: '<=', value: 18 }],
    ['>', { fact: 'age.years', op: '>', value: 18 }],
    ['>=', { fact: 'age.years', op: '>=', value: 18 }],
    ['contains', { fact: 'sponsors.income_sources', op: 'contains', value: 'salary' }],
  ])('%s on a missing fact is unknown', (_operator, raw) => {
    expect(evaluateCondition(compiled(raw), NO_FACTS)).toBe('unknown');
  });
});

describe('evaluateCondition on combinators', () => {
  const isLoan: RawCondition = { fact: 'funding.route', op: '==', value: 'loan' };
  const isSavings: RawCondition = { fact: 'funding.route', op: '==', value: 'savings' };
  const hasGap: RawCondition = { fact: 'study_gap.months', op: '>', value: 0 };

  it.each<[string, RawCondition, StudentFacts, string]>([
    ['all of true parts', { all: [isLoan, { not: isSavings }] }, LOAN, 'true'],
    ['all with one false part', { all: [isLoan, isSavings] }, LOAN, 'false'],
    ['all with a false and an unknown part', { all: [isSavings, hasGap] }, LOAN, 'false'],
    ['all with a true and an unknown part', { all: [isLoan, hasGap] }, LOAN, 'unknown'],
    ['all of nothing', { all: [] }, NO_FACTS, 'true'],
    ['any with one true part', { any: [isSavings, isLoan] }, LOAN, 'true'],
    ['any with a true and an unknown part', { any: [hasGap, isLoan] }, LOAN, 'true'],
    ['any with a false and an unknown part', { any: [isSavings, hasGap] }, LOAN, 'unknown'],
    ['any of false parts', { any: [isSavings] }, LOAN, 'false'],
    ['any of nothing', { any: [] }, NO_FACTS, 'false'],
    ['not of true', { not: isLoan }, LOAN, 'false'],
    ['not of false', { not: isSavings }, LOAN, 'true'],
    ['not of unknown', { not: hasGap }, LOAN, 'unknown'],
  ])('%s gives %s', (_name, raw, facts, expected) => {
    expect(evaluateCondition(compiled(raw), facts)).toBe(expected);
  });
});

describe('missingFacts', () => {
  it('lists each missing compared fact once, in order, and ignores exists', () => {
    const condition = compiled({
      all: [
        { fact: 'study_gap.months', op: '>', value: 0 },
        { fact: 'funding.route', op: '==', value: 'loan' },
        { fact: 'employment.has_history', op: 'exists' },
        { not: { fact: 'study_gap.months', op: '<', value: 3 } },
      ],
    });
    expect(missingFacts(condition, LOAN)).toEqual(['study_gap.months']);
  });
});
