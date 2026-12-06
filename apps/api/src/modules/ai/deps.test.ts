import { describe, expect, it } from 'vitest';
import { createAiGatewayDeps } from './deps';
import { AI_PURPOSES } from './purposes';

const database = { tenant: {} } as Parameters<typeof createAiGatewayDeps>[0]['database'];
const env = {
  AI_MODEL_FAST: 'claude-haiku-5-5',
  AI_MODEL_STRONG: 'claude-opus-5-5',
  AI_DISABLED_PURPOSES: [],
};

describe('createAiGatewayDeps', () => {
  it('uses the production registry', () => {
    const deps = createAiGatewayDeps({
      database,
      env,
      fetch,
      isKillSwitchOn: () => Promise.resolve(false),
      hasAiConsent: () => Promise.resolve(false),
    });
    expect(deps.registry).toBe(AI_PURPOSES);
  });

  it('has no provider without an API key, so every call answers ai_unavailable', () => {
    const deps = createAiGatewayDeps({
      database,
      env,
      fetch,
      isKillSwitchOn: () => Promise.resolve(false),
      hasAiConsent: () => Promise.resolve(false),
    });
    expect(deps.provider).toBeUndefined();
  });

  it('has a provider and the budget when a key is set', () => {
    const deps = createAiGatewayDeps({
      database,
      env: { ...env, ANTHROPIC_API_KEY: 'synthetic-key', AI_MONTHLY_BUDGET_MINOR_UNITS: 500 },
      fetch,
      isKillSwitchOn: () => Promise.resolve(false),
      hasAiConsent: () => Promise.resolve(false),
    });
    expect([deps.provider === undefined, deps.config.monthlyBudgetMinorUnits]).toEqual([
      false,
      500,
    ]);
  });
});
