import { describe, expect, it } from 'vitest';
import { decideFeature, decideGlobalAndTenant } from './feature-flags';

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

describe('decideGlobalAndTenant', () => {
  const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const global = (enabled: boolean) => ({ targetOrganisationId: '', enabled });
  const tenant = (enabled: boolean) => ({ targetOrganisationId: ORG, enabled });

  it.each([
    ['no flag at all', [], false],
    ['only the global flag, on', [global(true)], false],
    ['only the tenant flag, on', [tenant(true)], false],
    ['global on, tenant off', [global(true), tenant(false)], false],
    ['global off, tenant on', [global(false), tenant(true)], false],
    ['both off', [global(false), tenant(false)], false],
    ['both on', [global(true), tenant(true)], true],
  ])('%s', (_case, flags, expected) => {
    expect(decideGlobalAndTenant(flags)).toBe(expected);
  });
});
