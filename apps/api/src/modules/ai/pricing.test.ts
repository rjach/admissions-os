import { describe, expect, it } from 'vitest';
import { costInMinorUnits, priceOf, type ModelPrice } from './pricing';

function requirePrice(model: string): ModelPrice {
  const price = priceOf(model);
  if (!price) throw new Error(`${model} is missing from the price table`);
  return price;
}

const haiku = requirePrice('claude-haiku-5-5');
const opus = requirePrice('claude-opus-5-5');

describe('costInMinorUnits', () => {
  it.each([
    ['no tokens cost nothing', opus, 0, 0, 0],
    ['one input token rounds up to a cent', opus, 1, 0, 1],
    ['exactly one million Opus input tokens', opus, 1_000_000, 0, 400],
    ['exactly one million Opus output tokens', opus, 0, 1_000_000, 2000],
    ['a typical small Opus call', opus, 3_000, 500, 3],
    ['a typical small Haiku call still costs a whole cent', haiku, 3_000, 500, 1],
    ['Haiku at the long-prompt threshold uses the normal rate', haiku, 100_000, 0, 1],
    ['Haiku above the long-prompt threshold uses the higher rate', haiku, 100_001, 0, 6],
    ['Haiku long-prompt output uses the higher rate', haiku, 200_000, 1_000_000, 260],
  ])('%s', (_name, price, inputTokens, outputTokens, expected) => {
    expect(costInMinorUnits(price, { inputTokens, outputTokens })).toBe(expected);
  });
});

describe('priceOf', () => {
  it('knows nothing about a model missing from the table', () => {
    expect(priceOf('claude-unknown-model')).toBeUndefined();
  });

  it('does not treat object built-ins as models', () => {
    expect(priceOf('toString')).toBeUndefined();
  });
});
