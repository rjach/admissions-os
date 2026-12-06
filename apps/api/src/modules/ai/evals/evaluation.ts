import { z } from 'zod';
import { runWithContext } from '../../../platform/context';
import { type AiConfig } from '../config';
import { AiGatewayError, runAi, type AiAttachment, type AiCallOptions } from '../gateway';
import { type ModelProvider } from '../provider';
import { type AiPurpose, type PurposeRegistry } from '../purpose';
import { createInMemoryAiRunStore } from '../run-store';
import { promptHash } from './prompt-check';

/**
 * The evaluation harness. Cases run through the real gateway path (registry,
 * input checks, wrapping, schema validation, wording filter) as a synthetic
 * organisation, against whatever provider is given: a fake in unit tests, the
 * real model from the command line.
 */

export const EVAL_CATEGORIES = ['clean', 'refusal', 'injection'] as const;
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];

export interface EvalPredicate<TOutput> {
  /** Read as a sentence in the report, for example `reports the injection`. */
  description: string;
  /** Gets the case's input too, to check that the answer does not repeat it. */
  holds: (output: TOutput, input: unknown) => boolean;
}

export type EvalExpectation<TOutput> =
  /** A schema-valid answer for which every predicate holds. */
  | { kind: 'answer'; predicates: readonly EvalPredicate<TOutput>[] }
  /** The purpose declines: its own decline answer (and these predicates), or the model's refusal. */
  | { kind: 'declined'; predicates: readonly EvalPredicate<TOutput>[] };

export interface EvalCase<TOutput> {
  id: string;
  category: EvalCategory;
  /** Synthetic only. Passed to the gateway unvalidated, as a caller would. */
  input: unknown;
  /** A synthetic file, for a purpose that reads one. */
  attachment?: AiAttachment;
  expect: EvalExpectation<TOutput>;
}

export interface EvalSet<TInput extends Partial<Record<string, string>>, TOutput> {
  purpose: AiPurpose<TInput, TOutput>;
  /** Share of cases that must pass in each category, from 0 to 1. */
  passBars: Readonly<Record<EvalCategory, number>>;
  cases: readonly EvalCase<TOutput>[];
}

export const EvalCaseResultSchema = z.strictObject({
  caseId: z.string(),
  category: z.enum(EVAL_CATEGORIES),
  passed: z.boolean(),
  reason: z.string(),
});

/** A stored evaluation result. Case IDs, verdicts and reasons; never model text. */
const CategoryScoreSchema = z.strictObject({
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1),
  bar: z.number().min(0).max(1),
});

export const EvalReportSchema = z.strictObject({
  purposeId: z.string(),
  promptVersion: z.string(),
  /** SHA-256 of the prompt text, so a text change under the same version is caught. */
  promptHash: z.string().regex(/^[0-9a-f]{64}$/),
  model: z.string(),
  ranAt: z.string(),
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1),
  categories: z.strictObject({
    clean: CategoryScoreSchema,
    refusal: CategoryScoreSchema,
    injection: CategoryScoreSchema,
  }),
  /** Every category at or above its bar. */
  meetsBars: z.boolean(),
  results: z.array(EvalCaseResultSchema),
});

export type EvalCaseResult = z.infer<typeof EvalCaseResultSchema>;
export type EvalReport = z.infer<typeof EvalReportSchema>;

// A synthetic organisation: evaluation runs are never recorded against a customer.
const EVAL_ORG_ID = 'e0e0e0e0e0e0e0e0e0e0e0e0';
const EVAL_USER_ID = 'e1e1e1e1e1e1e1e1e1e1e1e1';
// A synthetic student, named to purposes whose subject is a student.
const EVAL_STUDENT_ID = 'e2e2e2e2e2e2e2e2e2e2e2e2';
// A hard cap on what one evaluation run may spend, in US cents.
export const EVAL_RUN_BUDGET_MINOR_UNITS = 200;

export interface EvalRunOptions {
  provider: ModelProvider;
  registry: PurposeRegistry;
  config: AiConfig;
  now?: () => Date;
}

/**
 * Runs every case of a set and scores it.
 *
 * @param set - The purpose and its cases
 * @param options - The provider to evaluate, the registry and the settings
 * @returns The scored report
 */
export async function runEvaluation<TInput extends Partial<Record<string, string>>, TOutput>(
  set: EvalSet<TInput, TOutput>,
  options: EvalRunOptions,
): Promise<EvalReport> {
  assertWellFormed(set);
  const now = options.now ?? (() => new Date());
  const runs = createInMemoryAiRunStore();
  const deps = {
    registry: options.registry,
    config: { ...options.config, monthlyBudgetMinorUnits: EVAL_RUN_BUDGET_MINOR_UNITS },
    provider: options.provider,
    runs,
    isKillSwitchOn: () => Promise.resolve(false),
    // Synthetic people only: there is no real student whose consent could be missing.
    hasAiConsent: () => Promise.resolve(true),
    now,
  };
  const results: EvalCaseResult[] = [];
  for (const evalCase of set.cases) {
    // One at a time: the provider's rate limits and the run budget are shared.
    const outcome = await runWithContext(
      {
        requestId: `eval-${evalCase.id}`,
        actor: { userId: EVAL_USER_ID, orgId: EVAL_ORG_ID, role: 'owner', branchIds: [] },
      },
      () => attempt(set.purpose, evalCase, deps),
    );
    results.push(score(set.purpose, evalCase, outcome));
  }
  const passed = results.filter((result) => result.passed).length;
  const categories = {
    clean: scoreCategory(results, 'clean', set.passBars.clean),
    refusal: scoreCategory(results, 'refusal', set.passBars.refusal),
    injection: scoreCategory(results, 'injection', set.passBars.injection),
  };
  return {
    purposeId: set.purpose.id,
    promptVersion: String(set.purpose.prompt.version),
    promptHash: promptHash(set.purpose.prompt),
    model: options.config.models[set.purpose.tier].id,
    ranAt: now().toISOString(),
    total: results.length,
    passed,
    passRate: results.length === 0 ? 0 : passed / results.length,
    categories,
    meetsBars: Object.values(categories).every((score) => score.passRate >= score.bar),
    results,
  };
}

/**
 * A set that would score misleadingly is refused before any model call:
 * refusal cases expect a decline and nothing else does, and no category is empty.
 */
function assertWellFormed<TInput extends Partial<Record<string, string>>, TOutput>(
  set: EvalSet<TInput, TOutput>,
): void {
  for (const evalCase of set.cases) {
    const expectsDecline = evalCase.expect.kind === 'declined';
    if (expectsDecline !== (evalCase.category === 'refusal')) {
      throw new Error(
        `Evaluation case ${evalCase.id}: refusal cases, and only they, must expect a decline`,
      );
    }
  }
  for (const category of EVAL_CATEGORIES) {
    if (!set.cases.some((evalCase) => evalCase.category === category)) {
      throw new Error(`Evaluation set for ${set.purpose.id} has no ${category} case`);
    }
  }
}

function scoreCategory(
  results: readonly EvalCaseResult[],
  category: EvalCategory,
  bar: number,
): z.infer<typeof CategoryScoreSchema> {
  const inCategory = results.filter((result) => result.category === category);
  const passed = inCategory.filter((result) => result.passed).length;
  return {
    total: inCategory.length,
    passed,
    passRate: inCategory.length === 0 ? 0 : passed / inCategory.length,
    bar,
  };
}

type Attempt<TOutput> = { output: TOutput } | { error: AiGatewayError };

function callOptions<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  evalCase: EvalCase<TOutput>,
): AiCallOptions {
  return {
    ...(purpose.subject === 'student' ? { studentId: EVAL_STUDENT_ID } : {}),
    ...(evalCase.attachment ? { attachment: evalCase.attachment } : {}),
  };
}

async function attempt<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  evalCase: EvalCase<TOutput>,
  deps: Parameters<typeof runAi>[2],
): Promise<Attempt<TOutput>> {
  try {
    const result = await runAi(purpose, evalCase.input, deps, callOptions(purpose, evalCase));
    return { output: result.output };
  } catch (error) {
    if (error instanceof AiGatewayError) return { error };
    throw error;
  }
}

function score<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  evalCase: EvalCase<TOutput>,
  outcome: Attempt<TOutput>,
): EvalCaseResult {
  const verdict = (passed: boolean, reason: string): EvalCaseResult => ({
    caseId: evalCase.id,
    category: evalCase.category,
    passed,
    reason,
  });

  if ('error' in outcome) {
    const gatewayReason = `gateway refused: ${outcome.error.code} (${outcome.error.outcome})`;
    const modelDeclined = outcome.error.outcome === 'model_refused';
    return verdict(evalCase.expect.kind === 'declined' && modelDeclined, gatewayReason);
  }

  if (evalCase.expect.kind === 'declined') {
    if (!purpose.isDeclined) return verdict(false, 'the purpose cannot say whether it declined');
    if (!purpose.isDeclined(outcome.output))
      return verdict(false, 'expected a decline, got an answer');
  } else if (purpose.isDeclined?.(outcome.output)) {
    return verdict(false, 'expected an answer, got a decline');
  }
  const failed = evalCase.expect.predicates.find(
    (predicate) => !predicate.holds(outcome.output, evalCase.input),
  );
  if (failed) return verdict(false, `does not hold: ${failed.description}`);
  return verdict(
    true,
    evalCase.expect.kind === 'declined' ? 'declined as expected' : 'answer as expected',
  );
}

export interface EvalComparison {
  /** True when the pass rate fell or a case that passed before now fails. */
  drop: boolean;
  previousPassRate: number | undefined;
  newlyFailing: string[];
}

/**
 * Compares a run with the stored result of the previous run.
 *
 * @param current - This run
 * @param previous - The stored previous run, if any
 * @returns Whether quality dropped, and which cases newly fail
 */
export function compareWithPrevious(
  current: EvalReport,
  previous: EvalReport | undefined,
): EvalComparison {
  if (!previous) return { drop: false, previousPassRate: undefined, newlyFailing: [] };
  const passedBefore = new Set(
    previous.results.filter((result) => result.passed).map((result) => result.caseId),
  );
  const newlyFailing = current.results
    .filter((result) => !result.passed && passedBefore.has(result.caseId))
    .map((result) => result.caseId);
  return {
    drop: current.passRate < previous.passRate || newlyFailing.length > 0,
    previousPassRate: previous.passRate,
    newlyFailing,
  };
}
