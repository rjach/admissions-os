import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { MemberRefSchema } from './records';
import { ReviewReasonSchema } from './documents';

/**
 * AI document reading and consistency findings (Release 1, area 3;
 * `docs/07-ai-system.md`, features 1 and 2; `docs/03-workflows.md`, step 4).
 *
 * A model reads one released document into fields with evidence and
 * confidence. Ordinary code compares the fields across one student's
 * documents and raises neutral findings: which field differs, between which
 * documents. A named person decides each finding. Nothing here judges whether
 * a document or a person is genuine, and nothing predicts an outcome.
 */

/** Shown wherever findings are shown (`.claude/rules/claims-and-wording.md`, "Always"). */
export const FINDINGS_DISCLAIMER_EN =
  'Findings help a person review the file. They do not check whether a document is authentic.';

export const EXTRACTION_FIELD_KINDS = ['name', 'date', 'identifier', 'text'] as const;
export type ExtractionFieldKind = (typeof EXTRACTION_FIELD_KINDS)[number];

interface ExtractionFieldDefinition {
  labelEn: string;
  kind: ExtractionFieldKind;
}

/**
 * Every field a model may read from a document. A field holds what is
 * written on that document, never a corrected value.
 */
export const EXTRACTION_FIELDS = {
  surname: { labelEn: 'Surname', kind: 'name' },
  given_names: { labelEn: 'Given names', kind: 'name' },
  full_name: { labelEn: 'Full name', kind: 'name' },
  full_name_devanagari: { labelEn: 'Full name in Devanagari', kind: 'name' },
  date_of_birth: { labelEn: 'Date of birth', kind: 'date' },
  father_name: { labelEn: "Father's name", kind: 'name' },
  mother_name: { labelEn: "Mother's name", kind: 'name' },
  passport_number: { labelEn: 'Passport number', kind: 'identifier' },
  citizenship_number: { labelEn: 'Citizenship certificate number', kind: 'identifier' },
  date_of_issue: { labelEn: 'Date of issue', kind: 'date' },
  date_of_expiry: { labelEn: 'Date of expiry', kind: 'date' },
  place_of_issue: { labelEn: 'Place of issue', kind: 'text' },
  issuing_district: { labelEn: 'Issuing district', kind: 'text' },
  institution: { labelEn: 'Institution', kind: 'text' },
  programme: { labelEn: 'Programme', kind: 'text' },
  completion_year: { labelEn: 'Year completed', kind: 'text' },
} as const satisfies Record<string, ExtractionFieldDefinition>;

export type ExtractionFieldKey = keyof typeof EXTRACTION_FIELDS;
export const EXTRACTION_FIELD_KEYS = Object.keys(EXTRACTION_FIELDS) as ExtractionFieldKey[];

/**
 * The document types AI may read in Release 1, and the fields read from each:
 * identity, birth, relationship and education documents. Financial documents
 * are read by a person until their fields and checks are agreed. The founder
 * may move this list into the country packs (`docs/07-ai-system.md`: "Fields
 * by type are defined in the country pack").
 */
export const EXTRACTION_FIELDS_BY_TYPE = {
  'np.passport': [
    'surname',
    'given_names',
    'date_of_birth',
    'passport_number',
    'date_of_issue',
    'date_of_expiry',
    'place_of_issue',
  ],
  'np.citizenship': [
    'full_name',
    'full_name_devanagari',
    'date_of_birth',
    'citizenship_number',
    'father_name',
    'mother_name',
    'issuing_district',
    'date_of_issue',
  ],
  'np.birth_certificate': [
    'full_name',
    'full_name_devanagari',
    'date_of_birth',
    'father_name',
    'mother_name',
  ],
  'np.see': ['full_name', 'date_of_birth', 'institution', 'programme', 'completion_year'],
  'np.plus2': ['full_name', 'date_of_birth', 'institution', 'programme', 'completion_year'],
  'np.bachelor': ['full_name', 'date_of_birth', 'institution', 'programme', 'completion_year'],
  'np.relationship_cert': ['full_name', 'full_name_devanagari', 'father_name', 'mother_name'],
  'np.dob_verification': ['full_name', 'full_name_devanagari', 'date_of_birth'],
  'np.name_verification': ['full_name', 'full_name_devanagari'],
} as const satisfies Record<string, readonly ExtractionFieldKey[]>;

export type ReadableDocumentType = keyof typeof EXTRACTION_FIELDS_BY_TYPE;
export const READABLE_DOCUMENT_TYPES = Object.keys(
  EXTRACTION_FIELDS_BY_TYPE,
) as ReadableDocumentType[];

/**
 * Whether AI may read a document type.
 *
 * @param documentType - A pack document type code
 * @returns true when the type has a field list
 */
export function isReadableDocumentType(documentType: string): documentType is ReadableDocumentType {
  return Object.hasOwn(EXTRACTION_FIELDS_BY_TYPE, documentType);
}

/** Whether a field was found on the document. `unreadable`: it is there but could not be read. */
export const EXTRACTED_FIELD_STATUSES = ['read', 'not_present', 'unreadable'] as const;
/** `low` is shown as low and goes to a person; it is never used in a comparison. */
export const EXTRACTION_CONFIDENCES = ['high', 'low'] as const;
export const DATE_CALENDARS = ['AD', 'BS'] as const;
export const NAME_SCRIPTS = ['latin', 'devanagari', 'mixed'] as const;

/** Whether the file could be read as the type the checklist item expects. */
export const EXTRACTION_READABILITIES = ['readable', 'not_expected_type', 'unreadable'] as const;
/** What a person should know about the image itself. Never a word about authenticity. */
export const EXTRACTION_QUALITY_NOTES = [
  'blurry',
  'cropped',
  'pages_missing',
  'handwritten',
  'low_contrast',
] as const;

/** Why a person cannot ask AI to read a document right now. The step is done by hand. */
export const AI_READING_UNAVAILABLE_REASONS = [
  // The `ai.document_reading` flag is not on both for everyone and for this
  // organisation. AI is off by default; Admissions OS turns it on.
  'turned_off',
  // No provider key is configured.
  'not_set_up',
  // Switched off for every organisation in the server's configuration.
  'switched_off',
  // The student has not consented to AI processing and to sending data abroad.
  'consent_missing',
  // The organisation's AI allowance for the month is used.
  'budget_used',
] as const;

/** A page region as fractions of the page, from the top left. */
export const FieldRegionSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

/** One field as read, without its value. The value is read through the audited reveal. */
export const ExtractedFieldSchema = z.object({
  key: z.enum(EXTRACTION_FIELD_KEYS),
  labelEn: z.string(),
  status: z.enum(EXTRACTED_FIELD_STATUSES),
  confidence: z.nullable(z.enum(EXTRACTION_CONFIDENCES)),
  calendar: z.nullable(z.enum(DATE_CALENDARS)),
  /** Page of the document, from 1. */
  page: z.nullable(z.number()),
  region: z.nullable(FieldRegionSchema),
  /** Low confidence, unreadable, or an AD date that does not exist: a person checks it. */
  needsPerson: z.boolean(),
});

export const ExtractionSummarySchema = z.object({
  id: z.string(),
  documentId: z.string(),
  documentType: z.string(),
  /** Always true: every screen marks this as AI-produced. */
  aiProduced: z.literal(true),
  model: z.string(),
  promptVersion: z.string(),
  requestedBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
  readability: z.enum(EXTRACTION_READABILITIES),
  qualityNotes: z.array(z.enum(EXTRACTION_QUALITY_NOTES)),
  /** The document contains text addressed to software. It was ignored and raised as a finding. */
  instructionsFound: z.boolean(),
  /** Bounded by the type's field list. */
  fields: z.array(ExtractedFieldSchema),
  needsPersonCount: z.number(),
});

/** Why the last AI reading of a document did not finish, in terms a person can act on. */
export const READING_FAILURES = [
  'turned_off',
  'not_set_up',
  'consent_missing',
  'budget_used',
  // The AI service did not answer in time, after retries.
  'ai_did_not_answer',
  // The answer did not fit the document type or was refused.
  'answer_not_usable',
  // A file type or file the model cannot read.
  'file_not_readable',
  // A newer file replaced this one before it was read.
  'document_replaced',
  'something_went_wrong',
] as const;

/** A reading asked for and not finished: waiting, running, or given up. Null once it is saved. */
export const ReadingJobSchema = z.object({
  status: z.enum(['queued', 'running', 'failed']),
  failure: z.nullable(z.enum(READING_FAILURES)),
});

/** What "read this document" answers: the reading is queued, or was already. */
export const ReadingRequestResultSchema = z.object({
  studentId: z.string(),
  documentId: z.string(),
  status: z.enum(['queued', 'running']),
});

export const DocumentAiViewSchema = z.object({
  studentId: z.string(),
  documentId: z.string(),
  documentType: z.string(),
  readable: z.boolean(),
  /** The latest reading of this exact file, or null. */
  extraction: z.nullable(ExtractionSummarySchema),
  /** A reading asked for and not saved yet, or null. Absent from older responses. */
  reading: z.optional(z.nullable(ReadingJobSchema)),
});

export type AiReadingUnavailableReason = (typeof AI_READING_UNAVAILABLE_REASONS)[number];

/** What each reason means, in plain words, for the person who cannot use AI reading. */
export const AI_READING_UNAVAILABLE_EXPLANATIONS_EN: Readonly<
  Record<AiReadingUnavailableReason, string>
> = {
  turned_off:
    'AI reading is turned off for your organisation. Admissions OS turns it on when your organisation asks. Read the documents by hand.',
  not_set_up: 'AI reading is not set up yet. Read the documents by hand.',
  switched_off: 'AI reading is switched off for now. Read the documents by hand.',
  consent_missing: 'The student has not consented to AI reading. Read the documents by hand.',
  budget_used:
    'Your organisation’s AI allowance for this month is used. Read the documents by hand.',
};

export const AiReadingStatusSchema = z.object({
  available: z.boolean(),
  reason: z.nullable(z.enum(AI_READING_UNAVAILABLE_REASONS)),
  /** The reason in plain words. Absent from older responses. */
  explanationEn: z.optional(z.nullable(z.string())),
});

/** One current document of the file and its latest reading. Bounded by the checklist items. */
export const FileAiDocumentSchema = z.object({
  documentId: z.string(),
  checklistItemId: z.string(),
  documentType: z.string(),
  nameEn: z.string(),
  readable: z.boolean(),
  extraction: z.nullable(ExtractionSummarySchema),
  /** A reading asked for and not saved yet, or null. Absent from older responses. */
  reading: z.optional(z.nullable(ReadingJobSchema)),
});

export const FileAiViewSchema = z.object({
  studentId: z.string(),
  aiReading: AiReadingStatusSchema,
  documents: z.array(FileAiDocumentSchema),
  openFindingCount: z.number(),
  disclaimerEn: z.string(),
});

const RevealedDateSchema = z.object({
  calendar: z.enum(DATE_CALENDARS),
  year: z.number(),
  month: z.number(),
  day: z.number(),
  /** `YYYY-MM-DD`. Null for a BS date until a sourced converter exists. */
  normalisedAd: z.nullable(z.string()),
});

export const RevealedFieldSchema = z.object({
  key: z.enum(EXTRACTION_FIELD_KEYS),
  /** Exactly as written on the document. Never corrected. */
  valueAsWritten: z.nullable(z.string()),
  script: z.nullable(z.enum(NAME_SCRIPTS)),
  date: z.nullable(RevealedDateSchema),
});

export const RevealedExtractionSchema = z.object({
  studentId: z.string(),
  extractionId: z.string(),
  aiProduced: z.literal(true),
  values: z.array(RevealedFieldSchema),
});

/** A person's decision on a finding (`docs/03-workflows.md`, step 4). */
export const FINDING_DECISIONS = [
  // Resolved, with a note saying how.
  'resolved',
  // Accepted as a genuine variation, with the proof named in the reason.
  'accepted',
  // A corrected document was requested.
  'document_requested',
] as const;
export type FindingDecision = (typeof FINDING_DECISIONS)[number];

/** `outdated`: a document it compares was replaced; the check runs again on the new one. */
export const FINDING_STATUSES = ['open', ...FINDING_DECISIONS, 'outdated'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** `rule`: ordinary code compared the values. `model`: a model compared them (names across scripts). */
export const FINDING_SOURCES = ['rule', 'model'] as const;
export const FINDING_SEVERITIES = ['info', 'warning'] as const;

/** The registered checks. Each is worded as an observation, never a verdict. */
export const FINDING_CHECKS = [
  // The same field has different values on two documents.
  'field_differs',
  // Two dates in different calendars; they are compared by a person until a converter exists.
  'date_calendars_differ',
  // Names in different scripts that a model read as different names.
  'name_differs_across_scripts',
  // Names in different scripts that could not be compared by code.
  'name_scripts_differ',
  // A field read with low confidence, or not readable.
  'field_needs_person',
  // The document could not be read as the expected type.
  'document_not_readable',
  // The document contains text addressed to software. It was ignored.
  'instructions_in_document',
] as const;
export type FindingCheck = (typeof FINDING_CHECKS)[number];

export const FindingDocumentSchema = z.object({
  documentId: z.string(),
  documentType: z.string(),
});

export const FindingSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  checkCode: z.enum(FINDING_CHECKS),
  source: z.enum(FINDING_SOURCES),
  /** True when a model took part: in reading the values (always) or in comparing them. */
  aiProduced: z.boolean(),
  severity: z.enum(FINDING_SEVERITIES),
  fieldKeys: z.array(z.enum(EXTRACTION_FIELD_KEYS)),
  /** One or two documents. */
  documents: z.array(FindingDocumentSchema),
  /** Plain words, without the values. The values are read through the audited reveal. */
  observationEn: z.string(),
  status: z.enum(FINDING_STATUSES),
  resolutionNote: z.nullable(z.string()),
  decidedBy: z.nullable(MemberRefSchema),
  decidedAt: z.nullable(z.string()),
  createdAt: z.string(),
});

export const RevealedFindingSchema = z.object({
  studentId: z.string(),
  findingId: z.string(),
  values: z.array(
    z.object({
      documentId: z.string(),
      key: z.enum(EXTRACTION_FIELD_KEYS),
      valueAsWritten: z.nullable(z.string()),
      calendar: z.nullable(z.enum(DATE_CALENDARS)),
      normalisedAd: z.nullable(z.string()),
    }),
  ),
});

export const FindingsQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  status: z.optional(z.enum(FINDING_STATUSES)),
  documentId: z.optional(ObjectIdSchema),
});

export const FindingParamsSchema = z.strictObject({
  studentId: ObjectIdSchema,
  findingId: ObjectIdSchema,
});

export const ExtractionParamsSchema = z.strictObject({
  studentId: ObjectIdSchema,
  extractionId: ObjectIdSchema,
});

export const FindingDecisionBodySchema = z.strictObject({
  outcome: z.enum(FINDING_DECISIONS),
  reason: ReviewReasonSchema,
});

export const FindingChangeResultSchema = z.object({
  studentId: z.string(),
  findingId: z.string(),
  status: z.enum(FINDING_STATUSES),
});

export const ConsistencyRunResultSchema = z.object({
  studentId: z.string(),
  /** Readings compared: the latest of each current document. */
  extractionsCompared: z.number(),
  findingsOpened: z.number(),
  findingsOutdated: z.number(),
});

export type ExtractedField = z.infer<typeof ExtractedFieldSchema>;
export type ExtractionSummary = z.infer<typeof ExtractionSummarySchema>;
export type DocumentAiView = z.infer<typeof DocumentAiViewSchema>;
export type FileAiView = z.infer<typeof FileAiViewSchema>;
export type RevealedExtraction = z.infer<typeof RevealedExtractionSchema>;
export type RevealedField = z.infer<typeof RevealedFieldSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type RevealedFinding = z.infer<typeof RevealedFindingSchema>;
export type FindingsQuery = z.infer<typeof FindingsQuerySchema>;
export type ConsistencyRunResult = z.infer<typeof ConsistencyRunResultSchema>;
export type AiReadingStatus = z.infer<typeof AiReadingStatusSchema>;
export type ReadingFailure = (typeof READING_FAILURES)[number];
export type ReadingJob = z.infer<typeof ReadingJobSchema>;
export type ReadingRequestResult = z.infer<typeof ReadingRequestResultSchema>;
export type ExtractionReadability = (typeof EXTRACTION_READABILITIES)[number];
export type ExtractionQualityNote = (typeof EXTRACTION_QUALITY_NOTES)[number];
export type DateCalendar = (typeof DATE_CALENDARS)[number];
export type NameScript = (typeof NAME_SCRIPTS)[number];
export type ExtractedFieldStatus = (typeof EXTRACTED_FIELD_STATUSES)[number];
export type ExtractionConfidence = (typeof EXTRACTION_CONFIDENCES)[number];
