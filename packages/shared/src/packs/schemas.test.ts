import { describe, expect, it } from 'vitest';
import { FigureValueSchema } from './schemas';

describe('FigureValueSchema rate', () => {
  it.each([0, 1, 1300, 10_000])('accepts %i basis points', (basisPoints) => {
    expect(FigureValueSchema.parse({ kind: 'rate', basis_points: basisPoints })).toEqual({
      kind: 'rate',
      basis_points: basisPoints,
    });
  });

  it.each<[string, unknown]>([
    ['a negative rate', -1],
    ['more than 100 %', 10_001],
    ['a fraction of a basis point', 12.5],
    ['a percentage written as text', '13%'],
  ])('rejects %s', (_case, basisPoints) => {
    expect(FigureValueSchema.safeParse({ kind: 'rate', basis_points: basisPoints }).success).toBe(
      false,
    );
  });

  it('rejects an unknown key, so a percent field cannot slip in beside the basis points', () => {
    expect(
      FigureValueSchema.safeParse({ kind: 'rate', basis_points: 1300, percent: 13 }).success,
    ).toBe(false);
  });
});
