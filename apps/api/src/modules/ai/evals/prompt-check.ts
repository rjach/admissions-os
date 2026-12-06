import { createHash } from 'node:crypto';
import { type AiPrompt } from '../purpose';
import { type EvalReport } from './evaluation';

/**
 * The SHA-256 of a prompt's text, stored with each evaluation result.
 *
 * @param prompt - The prompt
 * @returns Lowercase hex digest
 */
export function promptHash(prompt: AiPrompt): string {
  return createHash('sha256').update(prompt.system, 'utf8').digest('hex');
}

/**
 * Checks a stored result against the prompt in the code. A changed text under
 * the same version would let an unevaluated prompt pass as evaluated.
 *
 * @param stored - The stored evaluation result
 * @param purpose - The purpose whose prompt the code now holds
 * @returns A message when the prompt changed without a new version, else undefined
 */
export function storedResultProblem(
  stored: EvalReport,
  purpose: { id: string; prompt: AiPrompt },
): string | undefined {
  const version = String(purpose.prompt.version);
  if (stored.promptVersion !== version) return undefined;
  if (stored.promptHash === promptHash(purpose.prompt)) return undefined;
  return `${purpose.id}: the prompt text changed but its version is still ${version}. Bump the version and run the evaluation.`;
}
