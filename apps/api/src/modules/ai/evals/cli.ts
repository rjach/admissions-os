import { loadAiEnv } from '../../../config/env';
import { aiConfigFromEnv, aiProviderFromEnv } from '../config';
import { EVAL_PURPOSES } from './eval-purposes';
import { compareWithPrevious, runEvaluation, type EvalReport } from './evaluation';
import { readStoredResult, resultPath, storeResult } from './results';
import { EVAL_SETS, isEvalSetId } from './sets';

/**
 * `pnpm --filter @aos/api eval <purpose>`: runs a purpose's evaluation set
 * against the real model, compares it with the stored result, and stores the
 * new result only when it meets the bar without a drop.
 *
 * Exit codes: 0 passed or skipped (no API key), 1 below the bar or a drop, 2 usage error.
 */

const EXIT_PASSED = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

function write(line: string): void {
  process.stdout.write(`${line}\n`);
}

function printReport(report: EvalReport): void {
  write(`Purpose ${report.purposeId}, prompt v${report.promptVersion}, model ${report.model}`);
  for (const result of report.results) {
    write(
      `  ${result.passed ? 'PASS' : 'FAIL'}  ${result.category.padEnd(9)} ${result.caseId}: ${result.reason}`,
    );
  }
  write(`Passed ${report.passed} of ${report.total} (${(report.passRate * 100).toFixed(1)}%)`);
}

async function main(): Promise<number> {
  const purposeId = process.argv[2];
  if (purposeId === undefined || !isEvalSetId(purposeId)) {
    write(
      `Usage: pnpm --filter @aos/api eval <purpose>. Known purposes: ${Object.keys(EVAL_SETS).join(', ')}`,
    );
    return EXIT_USAGE;
  }
  const env = loadAiEnv(process.env);
  const provider = aiProviderFromEnv(env, fetch);
  if (!provider) {
    write(
      `SKIPPED: ANTHROPIC_API_KEY is not set, so ${purposeId} was not run against the real model. ` +
        'The unit tests run the same set against a fake provider.',
    );
    return EXIT_PASSED;
  }

  const set = EVAL_SETS[purposeId];
  const report = await runEvaluation(set, {
    provider,
    registry: EVAL_PURPOSES,
    config: aiConfigFromEnv(env),
  });
  printReport(report);

  const path = resultPath(purposeId);
  const comparison = compareWithPrevious(report, await readStoredResult(path));
  if (comparison.previousPassRate !== undefined) {
    write(`Previous pass rate ${(comparison.previousPassRate * 100).toFixed(1)}%`);
  }
  if (comparison.drop) {
    write(
      `DROP: newly failing ${comparison.newlyFailing.join(', ') || 'none'}; pass rate fell. Result not stored.`,
    );
    return EXIT_FAILED;
  }
  if (!report.meetsBars) {
    for (const [category, score] of Object.entries(report.categories)) {
      write(
        `  ${category}: ${score.passed} of ${score.total}, bar ${(score.bar * 100).toFixed(1)}%`,
      );
    }
    write('BELOW BAR in at least one category. Result not stored.');
    return EXIT_FAILED;
  }
  await storeResult(path, report);
  write(`Stored as the new baseline: ${path}`);
  return EXIT_PASSED;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(
      `Evaluation failed: ${error instanceof Error ? error.message : 'unknown error'}\n`,
    );
    process.exitCode = EXIT_FAILED;
  },
);
