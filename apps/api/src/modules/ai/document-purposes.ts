import {
  DATE_CALENDARS,
  EXTRACTED_FIELD_STATUSES,
  EXTRACTION_CONFIDENCES,
  EXTRACTION_FIELD_KEYS,
  EXTRACTION_QUALITY_NOTES,
  EXTRACTION_READABILITIES,
  NAME_SCRIPTS,
  READABLE_DOCUMENT_TYPES,
} from '@aos/shared';
import { z } from 'zod';
import { DOCUMENT_CONSISTENCY_PROMPT_V1 } from './prompts/document-consistency.v1';
import { DOCUMENT_EXTRACT_PROMPT_V1 } from './prompts/document-extract.v1';
import { definePurpose } from './purpose';

/**
 * The two Release 1 purposes (`docs/07-ai-system.md`, features 1 and 2).
 * Each names one student, so the gateway checks that student's consent first.
 */

const MAX_VALUE_CHARACTERS = 300;
const MAX_FIELDS = 20;
const MAX_QUALITY_NOTES = EXTRACTION_QUALITY_NOTES.length;
const MONTHS_IN_YEAR = 12;
// The longest Bikram Sambat month has 32 days. The real length of each month is checked
// against a sourced calendar table, which does not exist yet (see the area 3 report).
const MAX_DAY_OF_MONTH = 32;
const MIN_YEAR = 1900;
const MAX_YEAR = 2200;

/** Read in full by a strong model: a misread identity field is worse than a slower answer. */
const EXTRACT_MAX_PAGES = 10;
/**
 * An upper bound on the prompt tokens of one page: up to about 4,784 image tokens at the
 * highest resolution (claude-api skill, shared/model-migration.md, "High-resolution vision",
 * read 6 December 2026) plus the page's text. To be replaced by a measured value once
 * `count_tokens` can be run with the founder's key.
 */
const TOKENS_PER_PAGE_UPPER_BOUND = 8_000;
const EXTRACT_PROMPT_TOKEN_ALLOWANCE = 8_000;
// The upload check's own cap (platform/storage/upload-check.ts). Base64 adds a third, which
// keeps the request under the provider's 32 MB limit.
const EXTRACT_MAX_BYTES = 20 * 1024 * 1024;

const DatePartsSchema = z.strictObject({
  calendar: z.enum(DATE_CALENDARS),
  year: z.number().int().min(MIN_YEAR).max(MAX_YEAR),
  month: z.number().int().min(1).max(MONTHS_IN_YEAR),
  day: z.number().int().min(1).max(MAX_DAY_OF_MONTH),
});

const RegionSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
});

const ExtractedFieldOutputSchema = z
  .strictObject({
    key: z.enum(EXTRACTION_FIELD_KEYS),
    status: z.enum(EXTRACTED_FIELD_STATUSES),
    valueAsWritten: z.string().trim().min(1).max(MAX_VALUE_CHARACTERS).nullable(),
    script: z.enum(NAME_SCRIPTS).nullable(),
    date: DatePartsSchema.nullable(),
    confidence: z.enum(EXTRACTION_CONFIDENCES).nullable(),
    page: z.number().int().min(1).nullable(),
    region: RegionSchema.nullable(),
  })
  .refine(
    (field) =>
      field.status === 'read'
        ? field.valueAsWritten !== null && field.confidence !== null && field.page !== null
        : field.valueAsWritten === null &&
          field.confidence === null &&
          field.date === null &&
          field.script === null &&
          field.page === null &&
          field.region === null,
    {
      error: 'A field that was read has a value, a confidence and a page; any other has none',
      path: ['status'],
    },
  );

export const DocumentExtractInputSchema = z.strictObject({
  documentType: z.enum(READABLE_DOCUMENT_TYPES),
});

export const DocumentExtractOutputSchema = z
  .strictObject({
    readability: z.enum(EXTRACTION_READABILITIES),
    qualityNotes: z.array(z.enum(EXTRACTION_QUALITY_NOTES)).max(MAX_QUALITY_NOTES),
    instructionsFound: z.boolean(),
    fields: z.array(ExtractedFieldOutputSchema).max(MAX_FIELDS),
  })
  .refine(
    (output) => new Set(output.fields.map((field) => field.key)).size === output.fields.length,
    { error: 'Each field appears once', path: ['fields'] },
  )
  .refine(
    // Never a value from a file that could not be read as the expected type: no guessing.
    (output) =>
      output.readability === 'readable' || output.fields.every((field) => field.status !== 'read'),
    { error: 'A file that was not read has no values', path: ['fields'] },
  );

export type DocumentExtractInput = z.infer<typeof DocumentExtractInputSchema>;
export type DocumentExtractOutput = z.infer<typeof DocumentExtractOutputSchema>;
export type ExtractedFieldOutput = DocumentExtractOutput['fields'][number];

/**
 * Reads one released document of one student into the fields its type lists.
 * The file is sent whole: there is no way to send only some pages of a PDF
 * without a PDF library, so the page cap does that job.
 */
export const DOCUMENT_EXTRACT = definePurpose({
  id: 'document.extract',
  description:
    'Reads one released document into the fields its type lists, as written, with page, region and confidence.',
  allowedDataClasses: ['internal', 'sensitive'],
  subject: 'student',
  attachment: {
    dataClass: 'sensitive',
    maxBytes: EXTRACT_MAX_BYTES,
    maxPages: EXTRACT_MAX_PAGES,
    tokensPerPageUpperBound: TOKENS_PER_PAGE_UPPER_BOUND,
  },
  tier: 'strong',
  effort: 'medium',
  prompt: DOCUMENT_EXTRACT_PROMPT_V1,
  input: DocumentExtractInputSchema,
  fields: { documentType: { kind: 'reference', dataClass: 'internal' } },
  output: DocumentExtractOutputSchema,
  // Values copied from a document are not our words; every other string is an enum.
  verbatimOutputPaths: ['fields.*.valueAsWritten'],
  maxInputTokens: EXTRACT_MAX_PAGES * TOKENS_PER_PAGE_UPPER_BOUND + EXTRACT_PROMPT_TOKEN_ALLOWANCE,
  // Includes adaptive thinking, which counts against the output limit.
  maxOutputTokens: 8_192,
  timeoutMs: 120_000,
  isDeclined: (output) => output.readability !== 'readable',
});

const MAX_NAME_PAIRS_CHARACTERS = 8_000;
const MAX_NAME_PAIRS = 20;
const PAIR_ID_PATTERN = /^p\d{1,3}$/;
export const NAME_RELATIONS = ['same_name', 'different_name', 'cannot_tell'] as const;
export type NameRelation = (typeof NAME_RELATIONS)[number];

/** One pair of names, each as written on a different document of one student. */
export interface NamePair {
  pairId: string;
  fieldKey: string;
  a: { value: string; script: string };
  b: { value: string; script: string };
}

/**
 * The `namePairs` input: pairs numbered `p1`, `p2` and so on, as JSON. The
 * service and the evaluation set both build it here, so they send the same thing.
 *
 * @param pairs - The names to compare, without IDs
 * @returns The input value and the pairs with the IDs they were given
 * @throws Error when there are more pairs than one call takes
 */
export function encodeNamePairs(pairs: readonly Omit<NamePair, 'pairId'>[]): {
  namePairs: string;
  numbered: NamePair[];
} {
  if (pairs.length > MAX_NAME_PAIRS) {
    throw new Error(`At most ${String(MAX_NAME_PAIRS)} name pairs go in one call`);
  }
  const numbered = pairs.map((pair, index) => ({ pairId: `p${String(index + 1)}`, ...pair }));
  return { namePairs: JSON.stringify(numbered), numbered };
}

export const DocumentConsistencyInputSchema = z.strictObject({
  /** JSON: `[{ pairId, fieldKey, a: { value, script }, b: { value, script } }]`. Built by code. */
  namePairs: z.string().min(2).max(MAX_NAME_PAIRS_CHARACTERS),
});

export const DocumentConsistencyOutputSchema = z
  .strictObject({
    inputUsable: z.boolean(),
    instructionsFound: z.boolean(),
    comparisons: z
      .array(
        z.strictObject({
          pairId: z.string().regex(PAIR_ID_PATTERN),
          relation: z.enum(NAME_RELATIONS),
        }),
      )
      .max(MAX_NAME_PAIRS),
  })
  .refine((output) => output.inputUsable || output.comparisons.length === 0, {
    error: 'Input that is not name pairs gets no comparisons',
    path: ['comparisons'],
  })
  .refine(
    (output) =>
      new Set(output.comparisons.map((comparison) => comparison.pairId)).size ===
      output.comparisons.length,
    { error: 'Each pair appears once', path: ['comparisons'] },
  );

export type DocumentConsistencyInput = z.infer<typeof DocumentConsistencyInputSchema>;
export type DocumentConsistencyOutput = z.infer<typeof DocumentConsistencyOutputSchema>;

/** The most pairs one call compares. More are sent in further calls. */
export const MAX_NAME_PAIRS_PER_CALL = MAX_NAME_PAIRS;

/**
 * Compares names written in different scripts, which code cannot do. Every
 * other comparison is ordinary code in the documents module. The answer is
 * one word per pair; code writes the finding a person reads.
 */
export const DOCUMENT_CONSISTENCY = definePurpose({
  id: 'document.consistency',
  description:
    'Says whether two names, each as written on a different document of one student, write the same name in different scripts.',
  allowedDataClasses: ['personal'],
  subject: 'student',
  tier: 'fast',
  effort: 'low',
  prompt: DOCUMENT_CONSISTENCY_PROMPT_V1,
  input: DocumentConsistencyInputSchema,
  fields: { namePairs: { kind: 'document_text', dataClass: 'personal' } },
  output: DocumentConsistencyOutputSchema,
  // Checked against UTF-8 bytes; Devanagari takes three bytes a character.
  maxInputTokens: 32_000,
  maxOutputTokens: 2_048,
  timeoutMs: 30_000,
  isDeclined: (output) => !output.inputUsable,
});
