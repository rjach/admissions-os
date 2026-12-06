import { describe, expect, it, vi } from 'vitest';
import { createAiGatewayDeps, killSwitchFromFlags } from './deps';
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
      isFeatureOn: () => Promise.resolve(true),
      hasAiConsent: () => Promise.resolve(false),
    });
    expect(deps.registry).toBe(AI_PURPOSES);
  });

  it('has no provider without an API key, so every call answers ai_unavailable', () => {
    const deps = createAiGatewayDeps({
      database,
      env,
      fetch,
      isFeatureOn: () => Promise.resolve(true),
      hasAiConsent: () => Promise.resolve(false),
    });
    expect(deps.provider).toBeUndefined();
  });

  it('has a provider and the budget when a key is set', () => {
    const deps = createAiGatewayDeps({
      database,
      env: { ...env, ANTHROPIC_API_KEY: 'synthetic-key', AI_MONTHLY_BUDGET_MINOR_UNITS: 500 },
      fetch,
      isFeatureOn: () => Promise.resolve(true),
      hasAiConsent: () => Promise.resolve(false),
    });
    expect([deps.provider === undefined, deps.config.monthlyBudgetMinorUnits]).toEqual([
      false,
      500,
    ]);
  });
});

describe('killSwitchFromFlags', () => {
  const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

  it('reads the document reading flag for both document purposes', async () => {
    const asked: string[] = [];
    const killSwitch = killSwitchFromFlags((flagKey) => {
      asked.push(flagKey);
      return Promise.resolve(true);
    });
    expect(await killSwitch('document.extract', ORG_A)).toBe(false);
    expect(await killSwitch('document.consistency', ORG_A)).toBe(false);
    expect(asked).toEqual(['ai.document_reading', 'ai.document_reading']);
  });

  it('refuses when the flag is off for the organisation', async () => {
    const killSwitch = killSwitchFromFlags((_flagKey, orgId) => Promise.resolve(orgId === ORG_A));
    expect(await killSwitch('document.extract', ORG_A)).toBe(false);
    expect(await killSwitch('document.extract', ORG_B)).toBe(true);
  });

  it('refuses a purpose that has no flag, without reading any', async () => {
    const isFeatureOn = vi.fn(() => Promise.resolve(true));
    expect(await killSwitchFromFlags(isFeatureOn)('rules.refusal_probe', ORG_A)).toBe(true);
    expect(isFeatureOn).not.toHaveBeenCalled();
  });
});
