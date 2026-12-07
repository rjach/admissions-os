import { describe, expect, it } from 'vitest';
import { formatBasisPoints, parsePercentToBasisPoints } from './fees-labels';

describe('formatBasisPoints', () => {
  it.each([
    [0, '0%'],
    [2500, '25%'],
    [1250, '12.5%'],
    [1, '0.01%'],
    [10_000, '100%'],
  ])('shows %i basis points as %s', (basisPoints, text) => {
    expect(formatBasisPoints(basisPoints)).toBe(text);
  });
});

describe('parsePercentToBasisPoints', () => {
  it.each([
    ['0', 0],
    ['25', 2500],
    ['12.5', 1250],
    ['12.50%', 1250],
    ['100', 10_000],
  ])('reads %s as %i basis points', (text, basisPoints) => {
    expect(parsePercentToBasisPoints(text)).toBe(basisPoints);
  });

  it.each(['', '100.01', '-5', '12.345', 'half'])('refuses %s', (text) => {
    expect(parsePercentToBasisPoints(text)).toBeNull();
  });
});
