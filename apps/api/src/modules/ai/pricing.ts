/**
 * Model prices, in US cents per million tokens.
 *
 * Source: the claude-api skill's "Current Models" table (cached 2026-11-03),
 * read on 6 December 2026. Prices change: check the provider's pricing page
 * before changing a model, and update this table in the same change.
 * Claude Haiku 5.5 charges a higher rate once a prompt passes 100K tokens.
 */

export const COST_CURRENCY = 'USD';
const TOKENS_PER_PRICE_UNIT = 1_000_000;

export interface TokenRate {
  inputCentsPerMillion: number;
  outputCentsPerMillion: number;
}

export interface ModelPrice extends TokenRate {
  /** A higher rate for prompts above a size, where the model has one. */
  longPrompt?: TokenRate & { aboveInputTokens: number };
}

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-haiku-5-5': {
    inputCentsPerMillion: 10,
    outputCentsPerMillion: 50,
    longPrompt: { aboveInputTokens: 100_000, inputCentsPerMillion: 50, outputCentsPerMillion: 250 },
  },
  'claude-sonnet-5-5': { inputCentsPerMillion: 200, outputCentsPerMillion: 1000 },
  'claude-opus-5-5': { inputCentsPerMillion: 400, outputCentsPerMillion: 2000 },
};

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * The price of a model, or undefined when the table does not list it.
 *
 * @param model - Provider model ID
 * @returns Its price, or undefined
 */
export function priceOf(model: string): ModelPrice | undefined {
  return Object.hasOwn(MODEL_PRICES, model) ? MODEL_PRICES[model] : undefined;
}

/**
 * The cost of one call in whole US cents.
 *
 * Rounded up, never down: the result feeds a hard monthly budget, and a budget
 * that undercounts many small calls would let spend pass the cap.
 *
 * @param price - The model's price
 * @param usage - Tokens the provider reported
 * @returns Integer cents, zero only when no tokens were used
 */
export function costInMinorUnits(price: ModelPrice, usage: TokenUsage): number {
  const rate =
    price.longPrompt && usage.inputTokens > price.longPrompt.aboveInputTokens
      ? price.longPrompt
      : price;
  const centMillionths =
    usage.inputTokens * rate.inputCentsPerMillion + usage.outputTokens * rate.outputCentsPerMillion;
  return Math.ceil(centMillionths / TOKENS_PER_PRICE_UNIT);
}
