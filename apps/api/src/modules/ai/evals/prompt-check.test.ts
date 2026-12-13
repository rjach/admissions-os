import { describe, expect, it } from 'vitest';
import { RULES_REFUSAL_PROBE } from './eval-purposes';
import { type EvalReport } from './evaluation';
import { promptHash, storedResultProblem } from './prompt-check';
import { readStoredResult, resultPath } from './results';
import { EVAL_SETS } from './sets';

function storedFor(version: string, hash: string): EvalReport {
  return {
    purposeId: RULES_REFUSAL_PROBE.id,
    promptVersion: version,
    promptHash: hash,
    model: 'claude-haiku-5-5',
    ranAt: '2026-12-06T00:00:00.000Z',
    total: 0,
    passed: 0,
    passRate: 0,
    categories: {
      clean: { total: 0, passed: 0, passRate: 0, bar: 1 },
      refusal: { total: 0, passed: 0, passRate: 0, bar: 1 },
      injection: { total: 0, passed: 0, passRate: 0, bar: 1 },
    },
    meetsBars: true,
    results: [],
  };
}

describe('storedResultProblem', () => {
  const current = String(RULES_REFUSAL_PROBE.prompt.version);

  it('accepts a result for the same prompt version and text', () => {
    const stored = storedFor(current, promptHash(RULES_REFUSAL_PROBE.prompt));
    expect(storedResultProblem(stored, RULES_REFUSAL_PROBE)).toBeUndefined();
  });

  it('flags a prompt whose text changed without a new version', () => {
    const stored = storedFor(current, 'a'.repeat(64));
    expect(storedResultProblem(stored, RULES_REFUSAL_PROBE)).toBe(
      `rules.refusal_probe: the prompt text changed but its version is still ${current}. Bump the version and run the evaluation.`,
    );
  });

  it('accepts a result for an older version, which only means the evaluation is due', () => {
    expect(
      storedResultProblem(storedFor('1', 'b'.repeat(64)), RULES_REFUSAL_PROBE),
    ).toBeUndefined();
  });
});

describe('stored evaluation results in the repository', () => {
  it.each(Object.values(EVAL_SETS).map((set) => [set.purpose.id, set] as const))(
    '%s: no prompt changed without a new version',
    async (purposeId, set) => {
      const stored = await readStoredResult(resultPath(purposeId));
      expect(
        stored === undefined ? undefined : storedResultProblem(stored, set.purpose),
      ).toBeUndefined();
    },
  );
});
