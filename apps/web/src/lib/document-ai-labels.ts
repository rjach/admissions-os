import type {
  DateCalendar,
  ExtractedField,
  ExtractedFieldStatus,
  ExtractionQualityNote,
  ExtractionReadability,
  FindingDecision,
  FindingStatus,
  ReadingFailure,
} from '@aos/shared';

/*
  How AI reading and findings are named on screen. Whole phrases, so each can
  be translated as one. Observations, never verdicts: nothing here says
  whether a document or a person is genuine (claims-and-wording.md), and
  nothing predicts an outcome (ai-guardrails.md).
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
/**
 * Said after the reason AI reading is off (the reason's words come from
 * `AI_READING_UNAVAILABLE_EXPLANATIONS_EN` in shared): nothing else stops.
 */
export const AI_OFF_STILL_WORKS = 'Uploads, review and approval work as usual.';

export const FINDING_STATUS_LABELS: Record<FindingStatus, string> = {
  open: 'Open',
  resolved: 'Resolved',
  accepted: 'Accepted as a variation',
  document_requested: 'New document requested',
  outdated: 'Outdated',
};

export const FINDING_STATUS_TONES: Record<FindingStatus, BadgeTone> = {
  open: 'warning',
  resolved: 'success',
  accepted: 'success',
  document_requested: 'primary',
  outdated: 'neutral',
};

export const FINDING_SEVERITY_LABELS = {
  info: 'For information',
  warning: 'Needs a decision',
} as const;

export const FINDING_SOURCE_LABELS = {
  rule: 'Compared by fixed rules',
  model: 'Compared by AI',
} as const;

/** The three decisions, short enough for a segmented control. */
export const FINDING_DECISION_LABELS: Record<FindingDecision, string> = {
  resolved: 'Resolved',
  accepted: 'Variation',
  document_requested: 'New document',
};

/** What each decision means, and what its reason should say. */
export const FINDING_DECISION_HINTS: Record<FindingDecision, string> = {
  resolved: 'The difference is explained. Say how, for example which document is right.',
  accepted:
    'The difference is a known variation, such as a spelling across scripts. Name the document that shows it.',
  document_requested:
    'A corrected document is needed. Say which one. Return the document to the student from the review screen.',
};

export const FIELD_STATUS_LABELS: Record<ExtractedFieldStatus, string> = {
  read: 'Read',
  not_present: 'Not on the document',
  unreadable: 'Could not be read',
};

export const READABILITY_LABELS: Record<ExtractionReadability, string> = {
  readable: 'Read as the expected document',
  not_expected_type: 'This does not look like the expected document. Check it yourself.',
  unreadable: 'AI could not read this file. Check it yourself.',
};

export const QUALITY_NOTE_LABELS: Record<ExtractionQualityNote, string> = {
  blurry: 'Blurry',
  cropped: 'Edges cut off',
  pages_missing: 'Pages may be missing',
  handwritten: 'Handwritten',
  low_contrast: 'Low contrast',
};

export const CALENDAR_LABELS: Record<DateCalendar, string> = {
  AD: 'AD',
  BS: 'BS (Bikram Sambat)',
};

/** Where on a page, in thirds: whole phrases, so each translates as one. */
const PAGE_AREAS = [
  ['top left', 'top centre', 'top right'],
  ['middle left', 'centre', 'middle right'],
  ['bottom left', 'bottom centre', 'bottom right'],
] as const;

const THIRDS = 3;

function thirdOf(fraction: number): 0 | 1 | 2 {
  const index = Math.floor(Math.min(Math.max(fraction, 0), 0.999) * THIRDS);
  return index === 0 ? 0 : index === 1 ? 1 : 2;
}

/**
 * Where a field was read: "Page 2, top right". The region's centre decides the area.
 *
 * @param field - The page and region the model gave
 * @returns The place in words, or null when the model gave no page
 */
export function describeEvidence(field: Pick<ExtractedField, 'page' | 'region'>): string | null {
  if (field.page === null) return null;
  const page = `Page ${String(field.page)}`;
  if (!field.region) return page;
  const { x, y, width, height } = field.region;
  const area = PAGE_AREAS[thirdOf(y + height / 2)][thirdOf(x + width / 2)];
  return `${page}, ${area}`;
}

/** Why the last reading of a document did not finish, and what the person can do now. */
export const READING_FAILURE_LABELS: Record<ReadingFailure, string> = {
  turned_off: 'AI reading was turned off before this document was read. Read it by hand.',
  not_set_up: 'AI reading is not set up. Read this document by hand.',
  consent_missing: 'The student has not consented to AI reading. Read this document by hand.',
  budget_used:
    'Your organisation’s AI allowance for this month is used. Read this document by hand.',
  ai_did_not_answer:
    'The AI service did not answer in time. Try again, or read the document by hand.',
  answer_not_usable: 'AI could not give a usable reading of this document. Read it by hand.',
  file_not_readable: 'AI cannot read this file. Read it by hand.',
  document_replaced: 'A newer file replaced this one before it was read.',
  something_went_wrong:
    'Something went wrong while reading this document. Try again, or read it by hand.',
};
