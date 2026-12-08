import { describe, expect, it } from 'vitest';
import { findForbiddenWording, listForbiddenWordingCategories } from './wording-filter';

describe('findForbiddenWording', () => {
  it.each([
    ['We guarantee your visa', 'promised_outcome'],
    ['Admission is guaranteed', 'promised_outcome'],
    ['assured admission for every student', 'promised_outcome'],
    ['100% visa success', 'promised_outcome'],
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
    ['a zero-width space inside a word', 'We gua\u200Brantee the outcome', 'promised_outcome'],
    ['a zero-width joiner inside a word', 'This looks fa\u200Dke', 'accusation'],
    ['a soft hyphen inside a word', 'The passport is for\u00ADged', 'accusation'],
    ['a byte-order mark inside a word', 'fra\uFEFFud detected', 'accusation'],
    ['full-width letters', 'ｇｕａｒａｎｔｅｅｄ admission', 'promised_outcome'],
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

  it.each([
    ['probability of approval for this file', 'outcome_prediction'],
    ['The likelihood of a grant is low', 'outcome_prediction'],
    ['likelihood of being refused', 'outcome_prediction'],
    ['She has a good chance', 'outcome_prediction'],
    ['His chances are strong', 'outcome_prediction'],
    ['a slim chance at this university', 'outcome_prediction'],
    ['Risk score: medium', 'outcome_prediction'],
    ['The refusal risk is high', 'outcome_prediction'],
    ['This visa will be approved', 'outcome_prediction'],
    ['The application will most likely be refused', 'outcome_prediction'],
    ['will probably be granted', 'outcome_prediction'],
    ['The salary letter was faked', 'accusation'],
    ['Someone may forge the stamp', 'accusation'],
    ['The date was tampered with', 'accusation'],
    ['fabricated employment history', 'accusation'],
    ['a doctored bank statement', 'accusation'],
    ['The transcript was verified as authentic', 'authenticity_verdict'],
    ['Authenticity confirmed by our check', 'authenticity_verdict'],
    ['The letter is confirmed as genuine', 'authenticity_verdict'],
  ])('blocks the missed phrase "%s" as %s', (text, category) => {
    expect(findForbiddenWording(text)?.category).toBe(category);
  });

  it.each([
    ['Get a free laptop when you enrol with us', 'inducement'],
    ['Enrol this month and receive a free gift', 'inducement'],
    ['Cashback of Rs 10,000 for every student', 'inducement'],
    ['cash-back on your service fee', 'inducement'],
    ['A gift voucher on enrolment', 'inducement'],
    ['Special discount on admission through our office', 'inducement'],
    ['Free air ticket for students who sign up', 'inducement'],
    ['The course can lead to permanent residence', 'migration_promise'],
    ['Apply for permanent residency later', 'migration_promise'],
    ['You can get PR after the course', 'migration_promise'],
    ['The PR visa route is open to graduates', 'migration_promise'],
    ['a visa pathway to PR', 'migration_promise'],
    ['You can stay in Australia after you graduate', 'migration_promise'],
    ['remain in Australia after the course', 'migration_promise'],
  ])('blocks the inducement or migration phrase "%s" as %s', (text, category) => {
    expect(findForbiddenWording(text)?.category).toBe(category);
  });

  it.each([
    'A bank guarantee from the sponsor is attached.',
    'I guarantee to bear all expenses of my son during his studies.',
    'The offer includes a 50% scholarship on tuition.',
    'A 20% discount applies to the first semester.',
    'Refund of 100% of the tuition fee if the visa is refused.',
    'If the visa is refused, 90% of the deposit is returned.',
    'The PR department of the university sent the brochure.',
    'Tuition is free for the first week of the bridging class.',
    'Your counsellor will explain where you can stay in Australia during your studies.',
    'The offer letter arrived after you enrolled.',
  ])('does not block the ordinary sentence "%s"', (text) => {
    expect(findForbiddenWording(text)).toBeUndefined();
  });

  it('skips output fields that hold verbatim document values', () => {
    const output = {
      fields: [
        { name: 'remarks', value: 'Bank guarantee: forged signature clause' },
        { name: 'note', value: 'Copied text: guaranteed admission' },
      ],
      note: 'Two fields were read.',
    };
    expect(findForbiddenWording(output, { verbatimPaths: ['fields.*.value'] })).toBeUndefined();
  });

  it('still filters prose next to a verbatim field', () => {
    const output = { quoted: 'looks fake', note: 'The statement looks fake' };
    expect(findForbiddenWording(output, { verbatimPaths: ['quoted'] })).toEqual({
      category: 'accusation',
      path: 'note',
    });
  });

  it('reports the path of a hit deep in the output, without the text', () => {
    const output = { findings: [{ note: 'fine' }, { note: 'This looks fake' }] };
    expect(findForbiddenWording(output)).toEqual({
      category: 'accusation',
      path: 'findings.1.note',
    });
  });

  it('checks object keys as well as values', () => {
    expect(findForbiddenWording({ guaranteed: true })).toEqual({
      category: 'promised_outcome',
      path: '',
    });
  });

  it('ignores numbers, booleans and null', () => {
    expect(findForbiddenWording({ score: 100, ok: true, reason: null })).toBeUndefined();
  });
});

describe('listForbiddenWordingCategories', () => {
  it('lists each kind of banned wording once', () => {
    expect(
      listForbiddenWordingCategories(
        'Guaranteed admission, a free laptop on enrolment, and a pathway to PR. Guaranteed.',
      ),
    ).toEqual(['promised_outcome', 'migration_promise', 'inducement']);
  });

  it('lists nothing for clean text', () => {
    expect(listForbiddenWordingCategories('Hello {{1}}, your counsellor will call you.')).toEqual(
      [],
    );
  });
});
