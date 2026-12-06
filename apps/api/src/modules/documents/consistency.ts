import {
  EXTRACTION_FIELDS,
  type DateCalendar,
  type ExtractedFieldStatus,
  type ExtractionConfidence,
  type ExtractionFieldKey,
  type ExtractionReadability,
  type FindingCheck,
  type NameScript,
} from '@aos/shared';

/**
 * The consistency checks (`docs/07-ai-system.md`, feature 2) as ordinary
 * code, so each finding is testable and explainable. Pure functions: no
 * database, no model.
 *
 * Each document is compared with one anchor per field, never with every other
 * document, so one odd document raises one finding per field, not one per
 * pair. The anchor is the document a person would check first: the passport
 * for the student's name and an AD date of birth, the citizenship certificate
 * for a BS date of birth and the parents' names.
 *
 * Only values read with high confidence are compared. A low-confidence or
 * unreadable value is never compared: it becomes a `field_needs_person` finding.
 * Names in different scripts are not compared here; they become pairs for the
 * model, or a `name_scripts_differ` finding for a person.
 */

export interface DateParts {
  calendar: DateCalendar;
  year: number;
  month: number;
  day: number;
}

/** A value as written, from the sealed part of a reading. */
export interface ReadValue {
  key: ExtractionFieldKey;
  valueAsWritten: string;
  script: NameScript | null;
  date: DateParts | null;
}

/** One reading of one current document, opened for comparison. */
export interface ReadingForCheck {
  extractionId: string;
  documentId: string;
  checklistItemId: string;
  documentType: string;
  readability: ExtractionReadability;
  instructionsFound: boolean;
  fields: readonly {
    key: ExtractionFieldKey;
    status: ExtractedFieldStatus;
    confidence: ExtractionConfidence | null;
  }[];
  values: readonly ReadValue[];
}

/** A compared value, sealed on the finding. */
export interface FindingValue {
  documentId: string;
  key: ExtractionFieldKey;
  valueAsWritten: string | null;
  calendar: DateCalendar | null;
  normalisedAd: string | null;
}

export interface FindingDraft {
  checkCode: FindingCheck;
  severity: 'info' | 'warning';
  source: 'rule' | 'model';
  fieldKeys: ExtractionFieldKey[];
  /** One or two readings: the anchor first. */
  readings: ReadingForCheck[];
  values: FindingValue[];
  aiRunId: string | null;
}

/** A name on two documents in different scripts, which code cannot compare. */
export interface CrossScriptPair {
  group: NameGroup;
  fieldKeys: ExtractionFieldKey[];
  a: { reading: ReadingForCheck; name: NameOnDocument };
  b: { reading: ReadingForCheck; name: NameOnDocument };
}

export interface ConsistencyResult {
  findings: FindingDraft[];
  /** For the model, when it may run; otherwise each becomes a finding for a person. */
  crossScriptPairs: CrossScriptPair[];
}

type NameGroup = 'student_name' | 'father_name' | 'mother_name';

export interface NameOnDocument {
  value: string;
  script: NameScript;
  keys: ExtractionFieldKey[];
}

const STUDENT_NAME_ANCHORS = ['np.passport', 'np.citizenship', 'np.birth_certificate'];
const PARENT_NAME_ANCHORS = ['np.citizenship', 'np.birth_certificate', 'np.relationship_cert'];
const AD_DATE_ANCHORS = ['np.passport', 'np.birth_certificate', 'np.citizenship'];
const BS_DATE_ANCHORS = ['np.citizenship', 'np.birth_certificate', 'np.dob_verification'];
const IDENTIFIER_KEYS: readonly ExtractionFieldKey[] = ['passport_number', 'citizenship_number'];
const COMPARED_DATE_KEYS: readonly ExtractionFieldKey[] = ['date_of_birth'];
const DATE_PART_WIDTH = 2;
const YEAR_WIDTH = 4;

/**
 * The AD date a document states, as `YYYY-MM-DD`, when it is a real date.
 * A BS date has none until a sourced BS calendar table exists: converting one
 * needs the length of every month of every year, which is data, not arithmetic.
 *
 * @param date - The calendar and parts as read
 * @returns The AD date, or null for a BS date or a day that does not exist
 */
export function normalisedAdDate(date: DateParts): string | null {
  if (date.calendar !== 'AD') return null;
  const moment = new Date(Date.UTC(date.year, date.month - 1, date.day));
  const exists =
    moment.getUTCFullYear() === date.year &&
    moment.getUTCMonth() === date.month - 1 &&
    moment.getUTCDate() === date.day;
  if (!exists) return null;
  return [
    String(date.year).padStart(YEAR_WIDTH, '0'),
    String(date.month).padStart(DATE_PART_WIDTH, '0'),
    String(date.day).padStart(DATE_PART_WIDTH, '0'),
  ].join('-');
}

/**
 * Whether a person must look at a field: unreadable, read with low
 * confidence, or an AD date that does not exist.
 *
 * @param field - The field's status and confidence
 * @param value - Its value, when read
 */
export function fieldNeedsPerson(
  field: { status: ExtractedFieldStatus; confidence: ExtractionConfidence | null },
  value: ReadValue | undefined,
): boolean {
  if (field.status === 'unreadable') return true;
  if (field.status !== 'read') return false;
  if (field.confidence !== 'high') return true;
  return value?.date?.calendar === 'AD' && normalisedAdDate(value.date) === null;
}

/** A name for comparison: same letters, any case, any spacing, any order of parts. */
export function comparableName(value: string): string {
  return value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,'’]/g, ' ')
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .sort()
    .join(' ');
}

/** An identity number for comparison: letters and digits only, upper case. */
export function comparableIdentifier(value: string): string {
  return value
    .normalize('NFC')
    .toUpperCase()
    .replace(/[\s\-/.]/g, '');
}

function trustedValue(reading: ReadingForCheck, key: ExtractionFieldKey): ReadValue | undefined {
  const field = reading.fields.find((candidate) => candidate.key === key);
  if (field?.status !== 'read' || field.confidence !== 'high') return undefined;
  const value = reading.values.find((candidate) => candidate.key === key);
  if (value?.date?.calendar === 'AD' && normalisedAdDate(value.date) === null) return undefined;
  return value;
}

function scriptOf(value: ReadValue, fallback: NameScript): NameScript {
  return value.script ?? fallback;
}

/** The student's name on a document, in each script it is written in. */
function studentNames(reading: ReadingForCheck): NameOnDocument[] {
  const names: NameOnDocument[] = [];
  const surname = trustedValue(reading, 'surname');
  const givenNames = trustedValue(reading, 'given_names');
  if (surname && givenNames) {
    names.push({
      value: `${givenNames.valueAsWritten} ${surname.valueAsWritten}`,
      script: scriptOf(givenNames, 'latin'),
      keys: ['given_names', 'surname'],
    });
  }
  const fullName = trustedValue(reading, 'full_name');
  if (fullName) {
    names.push({
      value: fullName.valueAsWritten,
      script: scriptOf(fullName, 'latin'),
      keys: ['full_name'],
    });
  }
  const devanagari = trustedValue(reading, 'full_name_devanagari');
  if (devanagari) {
    names.push({
      value: devanagari.valueAsWritten,
      script: scriptOf(devanagari, 'devanagari'),
      keys: ['full_name_devanagari'],
    });
  }
  return names;
}

function parentNames(reading: ReadingForCheck, key: 'father_name' | 'mother_name') {
  const value = trustedValue(reading, key);
  return value
    ? [{ value: value.valueAsWritten, script: scriptOf(value, 'latin'), keys: [key] }]
    : [];
}

function byAnchorOrder<T extends { reading: ReadingForCheck }>(
  entries: readonly T[],
  anchors: readonly string[],
): T[] {
  const rank = (entry: T) => {
    const position = anchors.indexOf(entry.reading.documentType);
    return position === -1 ? anchors.length : position;
  };
  // Stable: documents of equal rank keep the order they came in (oldest first).
  return [...entries].sort((left, right) => rank(left) - rank(right));
}

function nameValue(reading: ReadingForCheck, name: NameOnDocument): FindingValue {
  return {
    documentId: reading.documentId,
    key: name.keys[0] ?? 'full_name',
    valueAsWritten: name.value,
    calendar: null,
    normalisedAd: null,
  };
}

function dateValue(reading: ReadingForCheck, value: ReadValue): FindingValue {
  return {
    documentId: reading.documentId,
    key: value.key,
    valueAsWritten: value.valueAsWritten,
    calendar: value.date?.calendar ?? null,
    normalisedAd: value.date ? normalisedAdDate(value.date) : null,
  };
}

function textValue(reading: ReadingForCheck, value: ReadValue): FindingValue {
  return {
    documentId: reading.documentId,
    key: value.key,
    valueAsWritten: value.valueAsWritten,
    calendar: null,
    normalisedAd: null,
  };
}

function uniqueKeys(...groups: readonly ExtractionFieldKey[][]): ExtractionFieldKey[] {
  return [...new Set(groups.flat())];
}

/** Compares one name group: same-script names against an anchor, cross-script anchors as a pair. */
function checkNameGroup(
  group: NameGroup,
  entries: readonly { reading: ReadingForCheck; name: NameOnDocument }[],
  anchors: readonly string[],
  result: ConsistencyResult,
): void {
  const ordered = byAnchorOrder(entries, anchors);
  const anchorByScript = new Map<NameScript, (typeof ordered)[number]>();
  for (const entry of ordered) {
    const anchor = anchorByScript.get(entry.name.script);
    if (!anchor) {
      anchorByScript.set(entry.name.script, entry);
      continue;
    }
    if (anchor.reading.documentId === entry.reading.documentId) continue;
    if (comparableName(anchor.name.value) === comparableName(entry.name.value)) continue;
    result.findings.push({
      checkCode: 'field_differs',
      severity: 'warning',
      source: 'rule',
      fieldKeys: uniqueKeys(anchor.name.keys, entry.name.keys),
      readings: [anchor.reading, entry.reading],
      values: [nameValue(anchor.reading, anchor.name), nameValue(entry.reading, entry.name)],
      aiRunId: null,
    });
  }
  const latin = anchorByScript.get('latin');
  const devanagari = anchorByScript.get('devanagari');
  if (latin && devanagari && latin.reading.documentId !== devanagari.reading.documentId) {
    result.crossScriptPairs.push({
      group,
      fieldKeys: uniqueKeys(devanagari.name.keys, latin.name.keys),
      a: devanagari,
      b: latin,
    });
  }
}

function checkDates(readings: readonly ReadingForCheck[], result: ConsistencyResult): void {
  for (const key of COMPARED_DATE_KEYS) {
    const entries = readings.flatMap((reading) => {
      const value = trustedValue(reading, key);
      return value?.date ? [{ reading, value, date: value.date }] : [];
    });
    const anchors: Partial<Record<DateCalendar, (typeof entries)[number]>> = {};
    for (const calendar of ['AD', 'BS'] as const) {
      const inCalendar = entries.filter((entry) => entry.date.calendar === calendar);
      const ordered = byAnchorOrder(
        inCalendar,
        calendar === 'AD' ? AD_DATE_ANCHORS : BS_DATE_ANCHORS,
      );
      const [anchor, ...others] = ordered;
      if (!anchor) continue;
      anchors[calendar] = anchor;
      for (const entry of others) {
        const same =
          entry.date.year === anchor.date.year &&
          entry.date.month === anchor.date.month &&
          entry.date.day === anchor.date.day;
        if (same || entry.reading.documentId === anchor.reading.documentId) continue;
        result.findings.push({
          checkCode: 'field_differs',
          severity: 'warning',
          source: 'rule',
          fieldKeys: [key],
          readings: [anchor.reading, entry.reading],
          values: [dateValue(anchor.reading, anchor.value), dateValue(entry.reading, entry.value)],
          aiRunId: null,
        });
      }
    }
    const { AD: adAnchor, BS: bsAnchor } = anchors;
    if (adAnchor && bsAnchor && adAnchor.reading.documentId !== bsAnchor.reading.documentId) {
      result.findings.push({
        checkCode: 'date_calendars_differ',
        severity: 'info',
        source: 'rule',
        fieldKeys: [key],
        readings: [bsAnchor.reading, adAnchor.reading],
        values: [
          dateValue(bsAnchor.reading, bsAnchor.value),
          dateValue(adAnchor.reading, adAnchor.value),
        ],
        aiRunId: null,
      });
    }
  }
}

function checkIdentifiers(readings: readonly ReadingForCheck[], result: ConsistencyResult): void {
  for (const key of IDENTIFIER_KEYS) {
    const entries = readings.flatMap((reading) => {
      const value = trustedValue(reading, key);
      return value ? [{ reading, value }] : [];
    });
    const [anchor, ...others] = entries;
    if (!anchor) continue;
    for (const entry of others) {
      if (
        comparableIdentifier(entry.value.valueAsWritten) ===
        comparableIdentifier(anchor.value.valueAsWritten)
      ) {
        continue;
      }
      result.findings.push({
        checkCode: 'field_differs',
        severity: 'warning',
        source: 'rule',
        fieldKeys: [key],
        readings: [anchor.reading, entry.reading],
        values: [textValue(anchor.reading, anchor.value), textValue(entry.reading, entry.value)],
        aiRunId: null,
      });
    }
  }
}

function checkEachReading(reading: ReadingForCheck, result: ConsistencyResult): void {
  const single = { source: 'rule' as const, readings: [reading], aiRunId: null };
  if (reading.readability !== 'readable') {
    result.findings.push({
      ...single,
      checkCode: 'document_not_readable',
      severity: 'warning',
      fieldKeys: [],
      values: [],
    });
  }
  if (reading.instructionsFound) {
    result.findings.push({
      ...single,
      checkCode: 'instructions_in_document',
      severity: 'warning',
      fieldKeys: [],
      values: [],
    });
  }
  const needsPerson = reading.fields
    .filter((field) =>
      fieldNeedsPerson(
        field,
        reading.values.find((value) => value.key === field.key),
      ),
    )
    .map((field) => field.key);
  if (reading.readability === 'readable' && needsPerson.length > 0) {
    result.findings.push({
      ...single,
      checkCode: 'field_needs_person',
      severity: 'info',
      fieldKeys: needsPerson,
      values: [],
    });
  }
}

/**
 * Runs every code check over the latest reading of each current document of
 * one student.
 *
 * @param readings - One per current document, oldest document first
 * @returns The findings code raised, and the name pairs code could not compare
 */
export function checkConsistency(readings: readonly ReadingForCheck[]): ConsistencyResult {
  const result: ConsistencyResult = { findings: [], crossScriptPairs: [] };
  for (const reading of readings) checkEachReading(reading, result);
  const readable = readings.filter((reading) => reading.readability === 'readable');
  const studentEntries = readable.flatMap((reading) =>
    studentNames(reading).map((name) => ({ reading, name })),
  );
  checkNameGroup('student_name', studentEntries, STUDENT_NAME_ANCHORS, result);
  for (const key of ['father_name', 'mother_name'] as const) {
    const entries = readable.flatMap((reading) =>
      parentNames(reading, key).map((name) => ({ reading, name })),
    );
    checkNameGroup(key, entries, PARENT_NAME_ANCHORS, result);
  }
  checkDates(readable, result);
  checkIdentifiers(readable, result);
  return result;
}

/**
 * The finding for a cross-script pair, from the model's answer or, when the
 * model did not run or could not tell, for a person to compare.
 *
 * @param pair - The two names
 * @param answer - The model's relation and its run, or undefined when no model ran
 * @returns A finding, or undefined when the model read them as the same name
 */
export function crossScriptFinding(
  pair: CrossScriptPair,
  answer: { relation: 'same_name' | 'different_name' | 'cannot_tell'; aiRunId: string } | undefined,
): FindingDraft | undefined {
  if (answer?.relation === 'same_name') return undefined;
  const differs = answer?.relation === 'different_name';
  return {
    checkCode: differs ? 'name_differs_across_scripts' : 'name_scripts_differ',
    severity: differs ? 'warning' : 'info',
    source: answer ? 'model' : 'rule',
    fieldKeys: pair.fieldKeys,
    readings: [pair.a.reading, pair.b.reading],
    values: [nameValue(pair.a.reading, pair.a.name), nameValue(pair.b.reading, pair.b.name)],
    aiRunId: answer?.aiRunId ?? null,
  };
}

/**
 * What makes two findings the same: check, fields and documents. IDs and
 * field names only, never values, so it can be stored and indexed.
 *
 * @param draft - The finding
 * @returns The key
 */
export function dedupeKeyOf(
  draft: Pick<FindingDraft, 'checkCode' | 'fieldKeys' | 'readings'>,
): string {
  const documents = draft.readings.map((reading) => reading.documentId).sort();
  return [draft.checkCode, [...draft.fieldKeys].sort().join('+'), documents.join('+')].join('|');
}

const NAME_KEYS: ReadonlySet<ExtractionFieldKey> = new Set([
  'surname',
  'given_names',
  'full_name',
  'full_name_devanagari',
]);

function fieldPhrase(fieldKeys: readonly ExtractionFieldKey[]): string {
  if (fieldKeys.length > 0 && fieldKeys.every((key) => NAME_KEYS.has(key))) return 'Name';
  const labels = fieldKeys.map((key) => EXTRACTION_FIELDS[key].labelEn);
  if (labels.length <= 1) return labels[0] ?? 'A field';
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1) ?? ''}`;
}

/** "Passport" reads "the passport"; "SEE or SLC marksheet" keeps its capitals. */
function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/**
 * The plain words a person reads for a finding, without the values (they are
 * revealed on an audited action). Observations only: what differs, where.
 *
 * @param finding - The check, the fields and the names of its documents, anchor first
 * @returns One or two sentences
 */
export function observationOf(finding: {
  checkCode: FindingCheck;
  fieldKeys: readonly ExtractionFieldKey[];
  documentNames: readonly string[];
}): string {
  const [first = 'This document', second = 'another document'] = finding.documentNames;
  const field = fieldPhrase(finding.fieldKeys);
  switch (finding.checkCode) {
    case 'field_differs':
      return `${field} differs between the ${lowerFirst(first)} and the ${lowerFirst(second)}.`;
    case 'date_calendars_differ':
      return `${field} is written in BS on the ${lowerFirst(first)} and in AD on the ${lowerFirst(second)}. Compare the two dates by hand; BS dates are not converted yet.`;
    case 'name_differs_across_scripts':
      return `${field} on the ${lowerFirst(first)} and the ${lowerFirst(second)} is written in different scripts, and the two were read as different names. Compare them by hand.`;
    case 'name_scripts_differ':
      return `${field} is written in different scripts on the ${lowerFirst(first)} and the ${lowerFirst(second)}. Compare the two by hand.`;
    case 'field_needs_person':
      return `${field} on the ${lowerFirst(first)} could not be read with confidence. Check it on the document.`;
    case 'document_not_readable':
      return `The ${lowerFirst(first)} could not be read as the expected document. Check the file.`;
    case 'instructions_in_document':
      return `The ${lowerFirst(first)} contains text addressed to software. It was ignored. Check the document.`;
  }
}
