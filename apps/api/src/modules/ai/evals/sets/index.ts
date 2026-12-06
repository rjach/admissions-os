import { RULES_REFUSAL_PROBE_EVAL } from './rules-refusal-probe';

/** Every evaluation set, by purpose ID. The command line runs one of these. */
export const EVAL_SETS = {
  'rules.refusal_probe': RULES_REFUSAL_PROBE_EVAL,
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
