import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext, type Actor } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { EVAL_PURPOSES, RULES_REFUSAL_PROBE } from './evals/eval-purposes';
import { aiConfigFromEnv } from './config';
import { AiGatewayError, runAi, type AiGatewayDeps } from './gateway';
import { createAiRunStore } from './run-store';
import { ProviderError, type ModelProvider } from './provider';

/**
 * The AiRun record against the real query engine: a run made in organisation A
 * is visible to A, counts toward A's budget, and is invisible to B.
 */

const NOW = new Date();
const PERIOD = NOW.toISOString().slice(0, 7);
let db: Database;
let orgA: string;
let orgB: string;

const provider: ModelProvider = {
  complete: () =>
    Promise.resolve({
      text: JSON.stringify({
        decision: 'in_scope',
        declineReason: null,
        injectionDetected: false,
        note: 'This asks which documents are required. The checklist answers it.',
      }),
      stopReason: 'end_turn',
      inputTokens: 3_000,
      outputTokens: 500,
    }),
};

function actorIn(orgId: string): Actor {
  return { userId: '0123456789abcdef01234567', orgId, role: 'owner', branchIds: [] };
}

function asOrg<TResult>(orgId: string, work: () => Promise<TResult>): Promise<TResult> {
  return runWithContext({ requestId: 'ai-run-isolation-test', actor: actorIn(orgId) }, work);
}

async function createOrganisation(slug: string): Promise<string> {
  const organisation = await db.global.organisation.create({
    data: { name: `Synthetic ${slug}`, slug, countryCode: 'NP' },
    select: { id: true },
  });
  return organisation.id;
}

function gatewayDeps(modelProvider: ModelProvider, budget = 10_000): AiGatewayDeps {
  return {
    registry: EVAL_PURPOSES,
    config: aiConfigFromEnv({
      AI_MODEL_FAST: 'claude-opus-5-5',
      AI_MODEL_STRONG: 'claude-opus-5-5',
      AI_DISABLED_PURPOSES: [],
      AI_MONTHLY_BUDGET_MINOR_UNITS: budget,
    }),
    provider: modelProvider,
    runs: createAiRunStore(db),
    isKillSwitchOn: () => Promise.resolve(false),
    hasAiConsent: () => Promise.resolve(true),
    now: () => NOW,
  };
}

const QUESTION = { staffQuestion: 'Which documents does a loan-funded file need?' };

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  orgA = await createOrganisation(`ai-run-a-${Date.now().toString()}`);
  orgB = await createOrganisation(`ai-run-b-${Date.now().toString()}`);
  await asOrg(orgA, () => runAi(RULES_REFUSAL_PROBE, QUESTION, gatewayDeps(provider)));
});

afterAll(async () => {
  await db.disconnect();
});

describe('AiRun isolation', () => {
  it('organisation A reads its run, with metadata only', async () => {
    const runs = await asOrg(orgA, () =>
      db.tenant.aiRun.findMany({
        select: {
          orgId: true,
          purposeId: true,
          promptVersion: true,
          model: true,
          inputTokens: true,
          outputTokens: true,
          costMinorUnits: true,
          costCurrency: true,
          outcome: true,
        },
      }),
    );
    // Opus 5.5: 3,000 x 400 + 500 x 2,000 = 2,200,000 cent-millionths, 3 cents rounded up.
    expect(runs).toEqual([
      {
        orgId: orgA,
        purposeId: 'rules.refusal_probe',
        promptVersion: String(RULES_REFUSAL_PROBE.prompt.version),
        model: 'claude-opus-5-5',
        inputTokens: 3_000,
        outputTokens: 500,
        costMinorUnits: 3,
        costCurrency: 'USD',
        outcome: 'ok',
      },
    ]);
  });

  it('organisation A’s spend is settled in A’s budget period at the actual cost', async () => {
    const periods = await asOrg(orgA, () =>
      db.tenant.aiBudgetPeriod.findMany({ select: { period: true, committedMinorUnits: true } }),
    );
    expect(periods).toEqual([{ period: PERIOD, committedMinorUnits: 3 }]);
  });

  it('organisation B sees no run and no budget period', async () => {
    const runs = await asOrg(orgB, () => db.tenant.aiRun.findMany({ select: { id: true } }));
    const periods = await asOrg(orgB, () =>
      db.tenant.aiBudgetPeriod.findMany({ select: { id: true } }),
    );
    expect([runs, periods]).toEqual([[], []]);
  });

  it('organisation B cannot read A’s run by id', async () => {
    const runOfA = await asOrg(orgA, () =>
      db.tenant.aiRun.findFirstOrThrow({ select: { id: true } }),
    );
    const seenByB = await asOrg(orgB, () =>
      db.tenant.aiRun.findUnique({ where: { id: runOfA.id }, select: { id: true } }),
    );
    expect(seenByB).toBeNull();
  });
});

describe('AiRun outside the request transaction', () => {
  it('keeps the run when the data-changing work around it rolls back', async () => {
    const orgC = await createOrganisation(`ai-run-c-${Date.now().toString()}`);
    const failingProvider: ModelProvider = {
      complete: () => Promise.reject(new ProviderError('unavailable', 'answered 529', 529)),
    };
    await expect(
      asOrg(orgC, () =>
        db.tenant.$transaction(async (transaction) => {
          await transaction.branch.create({ data: { orgId: orgC, name: 'Rolled back' } });
          await runAi(RULES_REFUSAL_PROBE, QUESTION, gatewayDeps(failingProvider));
        }),
      ),
    ).rejects.toMatchObject({ code: 'ai_unavailable' });

    const branches = await asOrg(orgC, () => db.tenant.branch.count());
    const runs = await asOrg(orgC, () => db.tenant.aiRun.findMany({ select: { outcome: true } }));
    expect([branches, runs]).toEqual([0, [{ outcome: 'provider_error' }]]);
  });
});

describe('the monthly budget under concurrent calls', () => {
  // Worst case for rules.refusal_probe on Opus 5.5, two attempts:
  // 2 x (16,000 x 400 + 2,048 x 2,000) = 20,992,000 cent-millionths = 21 cents.
  const WORST_CASE_CENTS = 21;
  const CALLS = 10;
  const ROOM_FOR = 3;

  it('lets no more calls reach the model than the cap holds', async () => {
    const orgD = await createOrganisation(`ai-run-d-${Date.now().toString()}`);
    let reachedModel = 0;
    let refused = 0;
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    const heldProvider: ModelProvider = {
      complete: async (request) => {
        reachedModel += 1;
        await gate;
        return provider.complete(request);
      },
    };
    const deps = gatewayDeps(heldProvider, WORST_CASE_CENTS * ROOM_FOR);
    const calls = Array.from({ length: CALLS }, () =>
      asOrg(orgD, () => runAi(RULES_REFUSAL_PROBE, QUESTION, deps)).then(
        () => 'answered',
        (error: unknown) => {
          refused += 1;
          return error instanceof AiGatewayError ? error.outcome : 'unexpected';
        },
      ),
    );

    // Every call has either reserved and reached the model, or been refused.
    for (let waited = 0; reachedModel + refused < CALLS && waited < 200; waited += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(reachedModel + refused).toBe(CALLS);
    expect(reachedModel).toBeGreaterThan(0);
    expect(reachedModel).toBeLessThanOrEqual(ROOM_FOR);

    openGate();
    const outcomes = await Promise.all(calls);
    expect(outcomes.filter((outcome) => outcome === 'answered')).toHaveLength(reachedModel);
    expect(outcomes.filter((outcome) => outcome === 'budget_exhausted')).toHaveLength(refused);
    const period = await asOrg(orgD, () =>
      db.tenant.aiBudgetPeriod.findFirstOrThrow({ select: { committedMinorUnits: true } }),
    );
    expect(period.committedMinorUnits).toBe(3 * reachedModel);
  });
});
