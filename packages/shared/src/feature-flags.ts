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

/** Suggested replies and conversation summaries in the WhatsApp inbox (docs/07-ai-system.md, feature 4). */
export const AI_INBOX_ASSISTANCE_FLAG = 'ai.inbox_assistance';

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
  {
    key: AI_INBOX_ASSISTANCE_FLAG,
    labelEn: 'AI inbox suggestions',
    descriptionEn:
      'Staff can ask AI for a suggested WhatsApp reply or a summary of a conversation linked to a student. A person edits and sends every reply. Off unless it is on for everyone and on for this organisation. Each student must also have consented.',
    rule: 'global_and_tenant',
  },
];
