/**
 * The AI gateway. Every model call in the application goes through `runAi`
 * with a registered purpose. Nothing outside modules/ai imports any other file
 * in it (ESLint enforces this): the provider, prices and stores stay internal.
 * Rules: .claude/rules/ai-guardrails.md and docs/07-ai-system.md.
 */
export { createAiGatewayDeps, killSwitchFromFlags, type AiGatewaySetup } from './deps';
export {
  AiGatewayError,
  checkAiAvailability,
  runAi,
  type AiAvailability,
  type AiAttachment,
  type AiCallOptions,
  type AiGatewayDeps,
  type AiResult,
} from './gateway';
export { type AiPurpose, type AttachmentMediaType } from './purpose';
export {
  DOCUMENT_CONSISTENCY,
  DOCUMENT_EXTRACT,
  encodeNamePairs,
  MAX_NAME_PAIRS_PER_CALL,
  type DocumentConsistencyOutput,
  type DocumentExtractOutput,
  type ExtractedFieldOutput,
  type NamePair,
  type NameRelation,
} from './document-purposes';
export {
  encodeTranscript,
  INBOX_REPLY_SUGGESTION,
  INBOX_SUMMARY,
  type InboxReplyOutput,
  type InboxSummaryOutput,
  type TranscriptLine,
} from './inbox-purposes';
export { AI_PURPOSES } from './purposes';
export { type AiRunOutcome } from './run-store';
// The same wording rules guard text people write that students read: templates and return reasons.
export {
  findForbiddenWording,
  listForbiddenWordingCategories,
  type WordingCategory,
} from './wording-filter';
