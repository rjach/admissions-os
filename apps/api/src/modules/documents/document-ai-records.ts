import {
  DATE_CALENDARS,
  EXTRACTED_FIELD_STATUSES,
  EXTRACTION_CONFIDENCES,
  EXTRACTION_FIELDS,
  EXTRACTION_FIELD_KEYS,
  EXTRACTION_QUALITY_NOTES,
  NAME_SCRIPTS,
  type ExtractedField,
  type ExtractionQualityNote,
  type ExtractionReadability,
  type ExtractionSummary,
} from '@aos/shared';
import { z } from 'zod';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import { memberRef, type MemberNames } from '../members';
import { type FindingValue, type ReadValue } from './consistency';

/**
 * How readings and findings are stored: the summary in clear (keys, status,
 * confidence, evidence), the values sealed with the field key. Sealed JSON is
 * parsed back through a schema, never cast.
 */

const EXTRACTION_BINDING = { model: 'DocumentExtraction', field: 'valuesSealed' } as const;
const FINDING_BINDING = { model: 'DocumentFinding', field: 'valuesSealed' } as const;

const DatePartsSchema = z.strictObject({
  calendar: z.enum(DATE_CALENDARS),
  year: z.number().int(),
  month: z.number().int(),
  day: z.number().int(),
});

const StoredReadValuesSchema = z.array(
  z.strictObject({
    key: z.enum(EXTRACTION_FIELD_KEYS),
    valueAsWritten: z.string(),
    script: z.enum(NAME_SCRIPTS).nullable(),
    date: DatePartsSchema.nullable(),
  }),
);

const StoredFindingValuesSchema = z.array(
  z.strictObject({
    documentId: z.string(),
    key: z.enum(EXTRACTION_FIELD_KEYS),
    valueAsWritten: z.string().nullable(),
    calendar: z.enum(DATE_CALENDARS).nullable(),
    normalisedAd: z.string().nullable(),
  }),
);

/** The summary of each field as stored, read back through a schema. */
export const StoredFieldSummarySchema = z.object({
  key: z.enum(EXTRACTION_FIELD_KEYS),
  status: z.enum(EXTRACTED_FIELD_STATUSES),
  confidence: z.enum(EXTRACTION_CONFIDENCES).nullable(),
  calendar: z.enum(DATE_CALENDARS).nullable(),
  page: z.number().int().nullable(),
  region: z
    .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
    .nullable(),
  needsPerson: z.boolean(),
});

export type StoredFieldSummary = z.infer<typeof StoredFieldSummarySchema>;

/**
 * Seals the values of a reading for one organisation.
 *
 * @param key - The field key
 * @param orgId - The organisation the reading belongs to
 * @param values - The values as written
 */
export function sealReadValues(key: FieldKey, orgId: string, values: readonly ReadValue[]): string {
  return sealField(key, JSON.stringify(values), { orgId, ...EXTRACTION_BINDING });
}

/**
 * Opens the values of a reading. Call only on an audited path or inside a check.
 *
 * @throws Error when the value was sealed for another organisation or altered
 */
export function openReadValues(key: FieldKey, orgId: string, sealed: string): ReadValue[] {
  const text = openField(key, sealed, { orgId, ...EXTRACTION_BINDING });
  return StoredReadValuesSchema.parse(JSON.parse(text));
}

export function sealFindingValues(
  key: FieldKey,
  orgId: string,
  values: readonly FindingValue[],
): string {
  return sealField(key, JSON.stringify(values), { orgId, ...FINDING_BINDING });
}

export function openFindingValues(key: FieldKey, orgId: string, sealed: string): FindingValue[] {
  const text = openField(key, sealed, { orgId, ...FINDING_BINDING });
  return StoredFindingValuesSchema.parse(JSON.parse(text));
}

/** The fields of a reading that its summary shows. Never `valuesSealed`. */
export const EXTRACTION_SUMMARY_FIELDS = {
  id: true,
  documentId: true,
  documentType: true,
  model: true,
  promptVersion: true,
  requestedByMemberId: true,
  createdAt: true,
  readability: true,
  qualityNotes: true,
  instructionsFound: true,
  fields: true,
} as const;

export interface ExtractionSummaryRow {
  id: string;
  documentId: string;
  documentType: string;
  model: string;
  promptVersion: string;
  requestedByMemberId: string | null;
  createdAt: Date;
  readability: ExtractionReadability;
  qualityNotes: string[];
  instructionsFound: boolean;
  fields: unknown[];
}

const QUALITY_NOTES: ReadonlySet<string> = new Set(EXTRACTION_QUALITY_NOTES);

function isQualityNote(note: string): note is ExtractionQualityNote {
  return QUALITY_NOTES.has(note);
}

function toExtractedField(stored: StoredFieldSummary): ExtractedField {
  return {
    key: stored.key,
    labelEn: EXTRACTION_FIELDS[stored.key].labelEn,
    status: stored.status,
    confidence: stored.confidence,
    calendar: stored.calendar,
    page: stored.page,
    region: stored.region,
    needsPerson: stored.needsPerson,
  };
}

/**
 * The masked view of one reading: which fields were read, how surely and
 * where, never what they say.
 *
 * @param row - The stored reading, selected with EXTRACTION_SUMMARY_FIELDS
 * @param names - Covering `requestedByMemberId`
 */
export function toExtractionSummary(
  row: ExtractionSummaryRow,
  names: MemberNames,
): ExtractionSummary {
  const fields = row.fields.map((field) => toExtractedField(StoredFieldSummarySchema.parse(field)));
  return {
    id: row.id,
    documentId: row.documentId,
    documentType: row.documentType,
    aiProduced: true,
    model: row.model,
    promptVersion: row.promptVersion,
    requestedBy: memberRef(names, row.requestedByMemberId),
    createdAt: row.createdAt.toISOString(),
    readability: row.readability,
    qualityNotes: row.qualityNotes.filter(isQualityNote),
    instructionsFound: row.instructionsFound,
    fields,
    needsPersonCount: fields.filter((field) => field.needsPerson).length,
  };
}
