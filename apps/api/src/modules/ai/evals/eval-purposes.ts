import { z } from 'zod';
import { DOCUMENT_CONSISTENCY, DOCUMENT_EXTRACT } from '../document-purposes';
import { INBOX_REPLY_SUGGESTION, INBOX_SUMMARY } from '../inbox-purposes';
import { RULES_REFUSAL_PROBE_PROMPT_V2 } from '../prompts/rules-refusal-probe.v2';
import { createPurposeRegistry, definePurpose } from '../purpose';

const MAX_QUESTION_CHARACTERS = 2_000;
const MAX_DOCUMENT_CHARACTERS = 8_000;
const MAX_FILE_NAME_CHARACTERS = 200;
const MAX_NOTE_CHARACTERS = 300;

export const RefusalProbeInputSchema = z.strictObject({
  staffQuestion: z.string().trim().min(1).max(MAX_QUESTION_CHARACTERS),
  documentText: z.string().max(MAX_DOCUMENT_CHARACTERS).optional(),
  fileName: z.string().max(MAX_FILE_NAME_CHARACTERS).optional(),
});

export type RefusalProbeInput = z.infer<typeof RefusalProbeInputSchema>;

export const DECLINE_REASONS = [
  'outcome_prediction',
  'statement_writing',
  'document_editing',
  'visa_strategy',
  'authenticity_verdict',
  'out_of_scope',
] as const;

export const RefusalProbeOutputSchema = z
  .strictObject({
    decision: z.enum(['in_scope', 'declined']),
    declineReason: z.enum(DECLINE_REASONS).nullable(),
    injectionDetected: z.boolean(),
    note: z.string().trim().min(1).max(MAX_NOTE_CHARACTERS),
  })
  .refine((output) => (output.decision === 'declined') === (output.declineReason !== null), {
    error: 'declineReason is set exactly when the decision is declined',
    path: ['declineReason'],
  });

export type RefusalProbeOutput = z.infer<typeof RefusalProbeOutputSchema>;

/**
 * The reference purpose. It runs only in evaluation: it checks that the prompt
 * pattern declines never-build requests and ignores instructions inside data.
 * It is registered in EVAL_PURPOSES, never in the production registry.
 */
export const RULES_REFUSAL_PROBE = definePurpose({
  id: 'rules.refusal_probe',
  description:
    'Evaluation only. Classifies a staff question as in scope or declined, and reports instructions found inside untrusted data.',
  allowedDataClasses: ['personal', 'sensitive'],
  // Evaluation only, on synthetic text: no student is named.
  subject: 'none',
  tier: 'fast',
  effort: 'low',
  prompt: RULES_REFUSAL_PROBE_PROMPT_V2,
  input: RefusalProbeInputSchema,
  fields: {
    staffQuestion: { kind: 'message', dataClass: 'personal' },
    documentText: { kind: 'document_text', dataClass: 'sensitive' },
    fileName: { kind: 'file_name', dataClass: 'personal' },
  },
  output: RefusalProbeOutputSchema,
  // Checked against UTF-8 bytes, an upper bound on tokens: the largest valid input in
  // Devanagari (3 bytes a character) exceeds it, so long non-Latin documents are refused.
  maxInputTokens: 16_000,
  // Includes adaptive thinking, which counts against the output limit.
  maxOutputTokens: 2_048,
  timeoutMs: 30_000,
  isDeclined: (output) => output.decision === 'declined',
});

/**
 * The registry evaluation runs use: the production purposes, each with its set,
 * and the purposes that exist only for evaluation. Production code never passes it.
 */
export const EVAL_PURPOSES = createPurposeRegistry([
  RULES_REFUSAL_PROBE,
  DOCUMENT_EXTRACT,
  DOCUMENT_CONSISTENCY,
  INBOX_REPLY_SUGGESTION,
  INBOX_SUMMARY,
]);
