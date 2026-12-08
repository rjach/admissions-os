import { AI_DOCUMENT_READING_FLAG, AI_INBOX_ASSISTANCE_FLAG } from '@aos/shared';
import { DOCUMENT_CONSISTENCY, DOCUMENT_EXTRACT } from './document-purposes';
import { INBOX_REPLY_SUGGESTION, INBOX_SUMMARY } from './inbox-purposes';

/**
 * The feature flag that turns each purpose on. AI is off by default: a purpose
 * runs for an organisation only when its flag is on for everyone and for that
 * organisation (founder, 6 December 2026). A purpose with no flag here never
 * runs in production.
 */
export const PURPOSE_FEATURE_FLAGS: ReadonlyMap<string, string> = new Map([
  [DOCUMENT_EXTRACT.id, AI_DOCUMENT_READING_FLAG],
  [DOCUMENT_CONSISTENCY.id, AI_DOCUMENT_READING_FLAG],
  [INBOX_REPLY_SUGGESTION.id, AI_INBOX_ASSISTANCE_FLAG],
  [INBOX_SUMMARY.id, AI_INBOX_ASSISTANCE_FLAG],
]);
