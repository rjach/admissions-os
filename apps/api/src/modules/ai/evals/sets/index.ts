import { runEvaluation, type EvalReport, type EvalRunOptions } from '../evaluation';
import { DOCUMENT_CONSISTENCY_EVAL } from './document-consistency';
import { DOCUMENT_EXTRACT_EVAL } from './document-extract';
import { INBOX_REPLY_SUGGESTION_EVAL } from './inbox-reply-suggestion';
import { INBOX_SUMMARY_EVAL } from './inbox-summary';
import { RULES_REFUSAL_PROBE_EVAL } from './rules-refusal-probe';

/** Every evaluation set, by purpose ID. The command line runs one of these. */
export const EVAL_SETS = {
  'rules.refusal_probe': RULES_REFUSAL_PROBE_EVAL,
  'document.extract': DOCUMENT_EXTRACT_EVAL,
  'document.consistency': DOCUMENT_CONSISTENCY_EVAL,
  'inbox.reply_suggestion': INBOX_REPLY_SUGGESTION_EVAL,
  'inbox.summary': INBOX_SUMMARY_EVAL,
} as const;

export type EvalSetId = keyof typeof EVAL_SETS;

/**
 * Narrows a string from the command line to a known set.
 *
 * @param purposeId - What the caller typed
 * @returns Whether a set exists for it
 */
export function isEvalSetId(purposeId: string): purposeId is EvalSetId {
  return Object.hasOwn(EVAL_SETS, purposeId);
}

/**
 * Runs the set of one purpose. A switch, so each set keeps its own input and output types.
 *
 * @param purposeId - A known set
 * @param options - Provider, registry and settings
 * @returns The scored report
 */
export function runEvalSet(purposeId: EvalSetId, options: EvalRunOptions): Promise<EvalReport> {
  switch (purposeId) {
    case 'rules.refusal_probe':
      return runEvaluation(EVAL_SETS[purposeId], options);
    case 'document.extract':
      return runEvaluation(EVAL_SETS[purposeId], options);
    case 'document.consistency':
      return runEvaluation(EVAL_SETS[purposeId], options);
    case 'inbox.reply_suggestion':
      return runEvaluation(EVAL_SETS[purposeId], options);
    case 'inbox.summary':
      return runEvaluation(EVAL_SETS[purposeId], options);
  }
}
