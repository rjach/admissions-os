/**
 * Feature flag keys the product reads, with the words the admin portal shows
 * for each, so the portal offers a pick list instead of free text.
 *
 * AI features are off by default (founder, 6 December 2026). An AI feature
 * runs for an organisation only when its global flag is on and that
 * organisation's flag is on; a missing flag is off.
 */

/** AI reading of documents and the name comparison across scripts (docs/07-ai-system.md). */
export const AI_DOCUMENT_READING_FLAG = 'ai.document_reading';

/** How a flag decides: both a global and a tenant flag must be on, or the usual rule. */
export const FLAG_RULES = ['global_and_tenant'] as const;
export type FlagRule = (typeof FLAG_RULES)[number];

export interface KnownFeatureFlag {
  key: string;
  labelEn: string;
  descriptionEn: string;
  rule: FlagRule;
}

export const KNOWN_FEATURE_FLAGS: readonly KnownFeatureFlag[] = [
  {
    key: AI_DOCUMENT_READING_FLAG,
    labelEn: 'AI document reading',
    descriptionEn:
      'Staff can ask AI to read identity, birth, relationship and education documents, and AI compares names written in different scripts. Off unless it is on for everyone and on for this organisation. Each student must also have consented.',
    rule: 'global_and_tenant',
  },
];
