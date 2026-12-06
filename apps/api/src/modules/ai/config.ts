import { type AiEnv } from '../../config/env';
import { priceOf, type ModelPrice } from './pricing';
import { createAnthropicProvider, type ModelProvider } from './provider';
import { type ModelTier } from './purpose';

/** The gateway's settings, built once at start-up. */
export interface AiConfig {
  models: Readonly<Record<ModelTier, { id: string; price: ModelPrice }>>;
  /** Purposes switched off for every organisation. */
  disabledPurposes: ReadonlySet<string>;
  monthlyBudgetMinorUnits: number;
}

/**
 * Builds the gateway settings from configuration.
 *
 * @param env - The AI settings from loadEnv or loadAiEnv
 * @returns The settings
 * @throws Error when a configured model has no price, because its spend could not be capped
 */
export function aiConfigFromEnv(env: AiEnv): AiConfig {
  return {
    models: { fast: pricedModel(env.AI_MODEL_FAST), strong: pricedModel(env.AI_MODEL_STRONG) },
    disabledPurposes: new Set(env.AI_DISABLED_PURPOSES),
    monthlyBudgetMinorUnits: env.AI_MONTHLY_BUDGET_MINOR_UNITS ?? 0,
  };
}

/**
 * The model provider, or undefined when no API key is configured. The gateway
 * answers `ai_unavailable` without one.
 *
 * @param env - The AI settings
 * @param fetchFunction - The fetch to call the provider with
 * @returns A provider, or undefined
 */
export function aiProviderFromEnv(
  env: AiEnv,
  fetchFunction: typeof fetch,
): ModelProvider | undefined {
  if (env.ANTHROPIC_API_KEY === undefined) return undefined;
  return createAnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY, fetch: fetchFunction });
}

function pricedModel(id: string): { id: string; price: ModelPrice } {
  const price = priceOf(id);
  if (!price) {
    throw new Error(
      `AI model ${id} has no price in modules/ai/pricing.ts. Add it before using it.`,
    );
  }
  return { id, price };
}
