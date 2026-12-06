import { AI_DOCUMENT_READING_FLAG } from '@aos/shared';
import { DOCUMENT_CONSISTENCY, DOCUMENT_EXTRACT } from './document-purposes';

/**
 * The feature flag that turns each purpose on. AI is off by default: a purpose
 * runs for an organisation only when its flag is on for everyone and for that
 * organisation (founder, 6 December 2026). A purpose with no flag here never
 * runs in production.
 */
export const PURPOSE_FEATURE_FLAGS: ReadonlyMap<string, string> = new Map([
  [DOCUMENT_EXTRACT.id, AI_DOCUMENT_READING_FLAG],
  [DOCUMENT_CONSISTENCY.id, AI_DOCUMENT_READING_FLAG],
]);
