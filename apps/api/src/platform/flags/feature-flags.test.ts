import { describe, expect, it } from 'vitest';
import { decideFeature } from './feature-flags';

describe('decideFeature', () => {
  it.each([
    ['no flag at all', [], false],
    ['only a global flag that is on', [true], true],
    ['only a tenant flag that is on', [true], true],
    ['a global kill switch over a tenant flag that is on', [false, true], false],
    ['a tenant kill switch under a global flag that is on', [true, false], false],
    ['both on', [true, true], true],
    ['both off', [false, false], false],
  ])('%s', (_case, states, expected) => {
    expect(decideFeature(states.map((enabled) => ({ enabled })))).toBe(expected);
  });
});
