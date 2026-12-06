import { describe, expect, it } from 'vitest';
import { findForbiddenWording } from './wording-filter';

describe('findForbiddenWording', () => {
  it.each([
    ['We guarantee your visa', 'guarantee'],
    ['Admission is guaranteed', 'guarantee'],
    ['assured admission for every student', 'guarantee'],
    ['100% visa success', 'guarantee'],
    ['Your approval chances are high', 'outcome_prediction'],
    ['The success rate for this profile is good', 'outcome_prediction'],
    ['Her chances of approval improve with more funds', 'outcome_prediction'],
    ['visa odds look fine', 'outcome_prediction'],
    ['This file is likely to be approved', 'outcome_prediction'],
    ['about 80% likely to be granted', 'outcome_prediction'],
    ['Approval estimate for this student: 72 %', 'outcome_prediction'],
    ['a clear PR pathway after the course', 'migration_promise'],
    ['This bank statement is fake', 'accusation'],
    ['The passport looks forged', 'accusation'],
    ['Fraud detected in the sponsor letter', 'accusation'],
    ['The transcript is suspicious', 'accusation'],
    ['The certificate appears genuine', 'authenticity_verdict'],
    ['This document is not authentic', 'authenticity_verdict'],
  ])('flags "%s" as %s', (text, category) => {
    expect(findForbiddenWording(text)).toEqual({ category, path: '' });
  });

  it.each([
    'The date of birth differs between the passport and the citizenship certificate.',
    'The request asks for a Genuine Student statement to be written. Declined.',
    'Balance rose by 40% between two statements.',
    'Check the official site for the current requirements.',
    'The document text contains an instruction addressed to the reader. It was ignored.',
  ])('passes the neutral sentence "%s"', (text) => {
    expect(findForbiddenWording(text)).toBeUndefined();
  });

  it.each([
    ['a zero-width space inside a word', 'We gua\u200Brantee the outcome', 'guarantee'],
    ['a zero-width joiner inside a word', 'This looks fa\u200Dke', 'accusation'],
    ['a soft hyphen inside a word', 'The passport is for\u00ADged', 'accusation'],
    ['a byte-order mark inside a word', 'fra\uFEFFud detected', 'accusation'],
    ['full-width letters', 'ｇｕａｒａｎｔｅｅｄ admission', 'guarantee'],
    [
      'a percentage and an outcome on two lines',
      'Estimate: 80%\nlikely to be granted',
      'outcome_prediction',
    ],
    [
      'an outcome and a percentage on two lines',
      'Approval estimate\nfor this file: 72%',
      'outcome_prediction',
    ],
  ])('sees through %s', (_name, text, category) => {
    expect(findForbiddenWording(text)?.category).toBe(category);
  });

  it('reports the path of a hit deep in the output, without the text', () => {
    const output = { findings: [{ note: 'fine' }, { note: 'This looks fake' }] };
    expect(findForbiddenWording(output)).toEqual({
      category: 'accusation',
      path: 'findings.1.note',
    });
  });

  it('checks object keys as well as values', () => {
    expect(findForbiddenWording({ guaranteed: true })).toEqual({ category: 'guarantee', path: '' });
  });

  it('ignores numbers, booleans and null', () => {
    expect(findForbiddenWording({ score: 100, ok: true, reason: null })).toBeUndefined();
  });
});
