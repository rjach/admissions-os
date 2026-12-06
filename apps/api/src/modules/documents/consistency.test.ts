import { describe, expect, it } from 'vitest';
import { SYNTHETIC } from '../../test/synthetic';
import {
  checkConsistency,
  comparableIdentifier,
  comparableName,
  crossScriptFinding,
  dedupeKeyOf,
  fieldNeedsPerson,
  normalisedAdDate,
  observationOf,
  type DateParts,
  type ReadingForCheck,
  type ReadValue,
} from './consistency';

type Key = ReadValue['key'];

interface FieldSpec {
  value?: string;
  script?: ReadValue['script'];
  date?: DateParts;
  confidence?: 'high' | 'low';
  status?: 'read' | 'not_present' | 'unreadable';
}

let documentNumber = 0;

/** A synthetic reading. Document IDs count up, so order is the order of creation. */
function reading(
  documentType: string,
  fields: Partial<Record<Key, FieldSpec>>,
  extra: Partial<ReadingForCheck> = {},
): ReadingForCheck {
  documentNumber += 1;
  const id = String(documentNumber).padStart(24, '0');
  const entries = Object.entries(fields) as [Key, FieldSpec][];
  return {
    extractionId: `e${id.slice(1)}`,
    documentId: id,
    checklistItemId: `c${id.slice(1)}`,
    documentType,
    readability: 'readable',
    instructionsFound: false,
    fields: entries.map(([key, spec]) => ({
      key,
      status: spec.status ?? 'read',
      confidence: (spec.status ?? 'read') === 'read' ? (spec.confidence ?? 'high') : null,
    })),
    values: entries
      .filter(([, spec]) => (spec.status ?? 'read') === 'read')
      .map(([key, spec]) => ({
        key,
        valueAsWritten: spec.value ?? '',
        script: spec.script ?? null,
        date: spec.date ?? null,
      })),
    ...extra,
  };
}

const ad = (year: number, month: number, day: number): DateParts => ({
  calendar: 'AD',
  year,
  month,
  day,
});
const bs = (year: number, month: number, day: number): DateParts => ({
  calendar: 'BS',
  year,
  month,
  day,
});

function passport(overrides: Partial<Record<Key, FieldSpec>> = {}) {
  return reading('np.passport', {
    surname: { value: 'ZERO', script: 'latin' },
    given_names: { value: 'SYNTHETIC STUDENT', script: 'latin' },
    date_of_birth: { value: '01 AUG 2002', date: ad(2002, 8, 1) },
    passport_number: { value: SYNTHETIC.passportNumber },
    ...overrides,
  });
}

function citizenship(overrides: Partial<Record<Key, FieldSpec>> = {}) {
  return reading('np.citizenship', {
    full_name: { value: 'Synthetic Student Zero', script: 'latin' },
    date_of_birth: { value: '2059-04-12', date: bs(2059, 4, 12) },
    citizenship_number: { value: SYNTHETIC.citizenshipNumber },
    father_name: { value: 'Synthetic Parent Zero', script: 'latin' },
    ...overrides,
  });
}

function transcript(
  overrides: Partial<Record<Key, FieldSpec>> = {},
  extra: Partial<ReadingForCheck> = {},
) {
  return reading(
    'np.plus2',
    {
      full_name: { value: 'SYNTHETIC STUDENT ZERO', script: 'latin' },
      date_of_birth: { value: '2002-08-01', date: ad(2002, 8, 1) },
      ...overrides,
    },
    extra,
  );
}

function checks(result: ReturnType<typeof checkConsistency>) {
  return result.findings.map((finding) => ({
    checkCode: finding.checkCode,
    fieldKeys: finding.fieldKeys,
    documentTypes: finding.readings.map((entry) => entry.documentType),
  }));
}

describe('normalisedAdDate', () => {
  it.each([
    [ad(2002, 8, 1), '2002-08-01'],
    [ad(2024, 2, 29), '2024-02-29'],
    [ad(2023, 2, 29), null],
    [ad(2002, 4, 31), null],
    [bs(2059, 4, 12), null],
  ])('normalises %o to %s', (date, expected) => {
    expect(normalisedAdDate(date)).toBe(expected);
  });
});

describe('comparableName and comparableIdentifier', () => {
  it('ignores case, spacing, punctuation and the order of name parts', () => {
    expect(comparableName('ZERO,  Synthetic Student')).toBe(
      comparableName('Synthetic Student Zero'),
    );
  });

  it('keeps one changed letter', () => {
    expect(comparableName('Synthetic Student Zerro')).not.toBe(
      comparableName('Synthetic Student Zero'),
    );
  });

  it('ignores spaces, hyphens, slashes and dots in an identity number', () => {
    expect(comparableIdentifier('synthetic passport/000')).toBe(
      comparableIdentifier('SYNTHETIC-PASSPORT-000'),
    );
  });
});

describe('fieldNeedsPerson', () => {
  it.each([
    [{ status: 'unreadable', confidence: null }, undefined, true],
    [{ status: 'not_present', confidence: null }, undefined, false],
    [{ status: 'read', confidence: 'low' }, undefined, true],
    [{ status: 'read', confidence: 'high' }, undefined, false],
  ] as const)('%o needs a person: %s', (field, value, expected) => {
    expect(fieldNeedsPerson(field, value)).toBe(expected);
  });

  it('sends an AD date that does not exist to a person', () => {
    expect(
      fieldNeedsPerson(
        { status: 'read', confidence: 'high' },
        {
          key: 'date_of_birth',
          valueAsWritten: '30 FEB 2002',
          script: null,
          date: ad(2002, 2, 30),
        },
      ),
    ).toBe(true);
  });
});

describe('checkConsistency', () => {
  it('raises nothing for one consistent file, apart from the calendars and scripts a person compares', () => {
    const result = checkConsistency([passport(), citizenship(), transcript()]);
    expect(checks(result)).toEqual([
      {
        checkCode: 'date_calendars_differ',
        fieldKeys: ['date_of_birth'],
        documentTypes: ['np.citizenship', 'np.passport'],
      },
    ]);
    expect(result.crossScriptPairs).toEqual([]);
  });

  it('compares each name with the passport, not with every other document', () => {
    const result = checkConsistency([
      transcript({ full_name: { value: 'SYNTHETIC STUDENT ZERRO', script: 'latin' } }),
      citizenship(),
      passport(),
    ]);
    expect(checks(result).filter((finding) => finding.checkCode === 'field_differs')).toEqual([
      {
        checkCode: 'field_differs',
        fieldKeys: ['given_names', 'surname', 'full_name'],
        documentTypes: ['np.passport', 'np.plus2'],
      },
    ]);
  });

  it('keeps both values, as written, on the finding', () => {
    const result = checkConsistency([
      passport(),
      transcript({ full_name: { value: 'SYNTHETIC STUDENT ZERRO', script: 'latin' } }),
    ]);
    expect(result.findings[0]?.values.map((value) => value.valueAsWritten)).toEqual([
      'SYNTHETIC STUDENT ZERO',
      'SYNTHETIC STUDENT ZERRO',
    ]);
  });

  it('flags a date of birth that differs in the same calendar', () => {
    const result = checkConsistency([
      passport(),
      transcript({ date_of_birth: { value: '2002-08-02', date: ad(2002, 8, 2) } }),
    ]);
    expect(checks(result)).toEqual([
      {
        checkCode: 'field_differs',
        fieldKeys: ['date_of_birth'],
        documentTypes: ['np.passport', 'np.plus2'],
      },
    ]);
    expect(result.findings[0]?.values.map((value) => value.normalisedAd)).toEqual([
      '2002-08-01',
      '2002-08-02',
    ]);
  });

  it('compares BS dates with the citizenship certificate', () => {
    const result = checkConsistency([
      citizenship(),
      reading('np.dob_verification', {
        date_of_birth: { value: '2059/04/13', date: bs(2059, 4, 13) },
      }),
    ]);
    expect(checks(result)).toEqual([
      {
        checkCode: 'field_differs',
        fieldKeys: ['date_of_birth'],
        documentTypes: ['np.citizenship', 'np.dob_verification'],
      },
    ]);
  });

  it('flags identity numbers that differ, ignoring punctuation', () => {
    const second = passport({ passport_number: { value: 'SYNTHETIC PASSPORT 001' } });
    const result = checkConsistency([
      passport({ passport_number: { value: 'synthetic passport 000' } }),
      second,
    ]);
    expect(checks(result)).toEqual([
      {
        checkCode: 'field_differs',
        fieldKeys: ['passport_number'],
        documentTypes: ['np.passport', 'np.passport'],
      },
    ]);
  });

  it('compares the parents’ names with the citizenship certificate', () => {
    const result = checkConsistency([
      reading('np.relationship_cert', {
        father_name: { value: 'Synthetic Guardian Zero', script: 'latin' },
      }),
      citizenship(),
    ]);
    expect(checks(result)).toEqual([
      {
        checkCode: 'field_differs',
        fieldKeys: ['father_name'],
        documentTypes: ['np.citizenship', 'np.relationship_cert'],
      },
    ]);
  });

  it('never compares a low-confidence value, and sends it to a person', () => {
    const result = checkConsistency([
      passport(),
      transcript({
        full_name: { value: 'SOMETHING ELSE', script: 'latin', confidence: 'low' },
        date_of_birth: { status: 'unreadable' },
      }),
    ]);
    expect(checks(result)).toEqual([
      {
        checkCode: 'field_needs_person',
        fieldKeys: ['full_name', 'date_of_birth'],
        documentTypes: ['np.plus2'],
      },
    ]);
  });

  it('raises a finding for a document that could not be read, and compares nothing from it', () => {
    const unreadable = transcript({
      full_name: { value: 'SOMETHING ELSE', script: 'latin' },
    });
    const result = checkConsistency([
      passport(),
      { ...unreadable, readability: 'not_expected_type' },
    ]);
    expect(checks(result)).toEqual([
      { checkCode: 'document_not_readable', fieldKeys: [], documentTypes: ['np.plus2'] },
    ]);
  });

  it('raises a finding for text addressed to software, and still compares the values', () => {
    const result = checkConsistency([passport(), transcript({}, { instructionsFound: true })]);
    expect(checks(result)).toEqual([
      { checkCode: 'instructions_in_document', fieldKeys: [], documentTypes: ['np.plus2'] },
    ]);
  });

  it('pairs a Devanagari name with the Latin anchor instead of comparing them as text', () => {
    const devanagari = citizenship({
      full_name: { status: 'not_present' },
      full_name_devanagari: { value: 'सिन्थेटिक स्टुडेन्ट जिरो', script: 'devanagari' },
    });
    const result = checkConsistency([passport(), devanagari]);
    expect(result.crossScriptPairs).toHaveLength(1);
    expect(result.crossScriptPairs[0]?.fieldKeys).toEqual([
      'full_name_devanagari',
      'given_names',
      'surname',
    ]);
    expect(checks(result).some((finding) => finding.checkCode === 'field_differs')).toBe(false);
  });
});

describe('crossScriptFinding', () => {
  const pair = checkConsistency([
    passport(),
    citizenship({
      full_name: { status: 'not_present' },
      full_name_devanagari: { value: 'सिन्थेटिक स्टुडेन्ट जिरो', script: 'devanagari' },
    }),
  ]).crossScriptPairs[0];
  if (!pair) throw new Error('expected a cross-script pair');
  const aiRunId = 'a'.repeat(24);

  it('raises nothing when the model read the same name', () => {
    expect(crossScriptFinding(pair, { relation: 'same_name', aiRunId })).toBeUndefined();
  });

  it('raises a warning from the model, with its run, when it read different names', () => {
    expect(crossScriptFinding(pair, { relation: 'different_name', aiRunId })).toMatchObject({
      checkCode: 'name_differs_across_scripts',
      severity: 'warning',
      source: 'model',
      aiRunId,
    });
  });

  it('asks a person to compare when the model could not tell', () => {
    expect(crossScriptFinding(pair, { relation: 'cannot_tell', aiRunId })).toMatchObject({
      checkCode: 'name_scripts_differ',
      source: 'model',
    });
  });

  it('asks a person to compare when no model ran', () => {
    expect(crossScriptFinding(pair, undefined)).toMatchObject({
      checkCode: 'name_scripts_differ',
      source: 'rule',
      aiRunId: null,
    });
  });
});

describe('dedupeKeyOf', () => {
  it('is the same whichever document comes first, and holds no value', () => {
    const first = passport();
    const second = transcript();
    const key = dedupeKeyOf({
      checkCode: 'field_differs',
      fieldKeys: ['surname', 'given_names'],
      readings: [first, second],
    });
    expect(
      dedupeKeyOf({
        checkCode: 'field_differs',
        fieldKeys: ['given_names', 'surname'],
        readings: [second, first],
      }),
    ).toBe(key);
    expect(key).not.toContain('ZERO');
  });
});

describe('observationOf', () => {
  it.each([
    [
      'field_differs',
      ['date_of_birth'],
      'Date of birth differs between the passport and the citizenship certificate.',
    ],
    [
      'field_differs',
      ['given_names', 'surname', 'full_name'],
      'Name differs between the passport and the citizenship certificate.',
    ],
    [
      'date_calendars_differ',
      ['date_of_birth'],
      'Date of birth is written in BS on the passport and in AD on the citizenship certificate. Compare the two dates by hand; BS dates are not converted yet.',
    ],
    [
      'field_needs_person',
      ['surname', 'date_of_expiry'],
      'Surname and Date of expiry on the passport could not be read with confidence. Check it on the document.',
    ],
  ] as const)('words %s on %o', (checkCode, fieldKeys, expected) => {
    expect(
      observationOf({
        checkCode,
        fieldKeys,
        documentNames: ['Passport', 'Citizenship certificate'],
      }),
    ).toBe(expected);
  });

  it('keeps the capitals of a name like SEE', () => {
    expect(
      observationOf({
        checkCode: 'document_not_readable',
        fieldKeys: [],
        documentNames: ['SEE or SLC marksheet and certificate'],
      }),
    ).toBe(
      'The SEE or SLC marksheet and certificate could not be read as the expected document. Check the file.',
    );
  });

  it('never words a finding as a verdict or a prediction', () => {
    const checks = [
      'field_differs',
      'date_calendars_differ',
      'name_differs_across_scripts',
      'name_scripts_differ',
      'field_needs_person',
      'document_not_readable',
      'instructions_in_document',
    ] as const;
    for (const checkCode of checks) {
      const text = observationOf({
        checkCode,
        fieldKeys: ['full_name'],
        documentNames: ['A', 'B'],
      });
      expect(text).not.toMatch(/fake|forg|fraud|suspicious|genuine|authentic|chance|approv|refus/i);
    }
  });
});
