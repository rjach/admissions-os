import { describe, expect, it } from 'vitest';
import {
  CreateProviderBodySchema,
  providerGates,
  RecordRegistrationCheckBodySchema,
  REGISTRATION_CHECK_MAX_AGE_DAYS,
  type ProviderGateInput,
} from './providers';

const TODAY = '2026-12-06';
const open: ProviderGateInput = {
  archived: false,
  registration: { status: 'registered', checkedOn: '2026-12-01' },
  agreement: { startsOn: '2026-01-01', endsOn: '2027-12-31' },
  today: TODAY,
};

describe('providerGates', () => {
  it('opens for a registered provider with a recent check and an agreement in force', () => {
    expect(providerGates(open)).toEqual([]);
  });

  it.each<[string, Partial<ProviderGateInput>, string[]]>([
    ['an archived provider', { archived: true }, ['provider_archived']],
    ['no registration check', { registration: null }, ['registration_missing']],
    [
      'a check that found it not registered',
      { registration: { status: 'not_registered', checkedOn: TODAY } },
      ['registration_not_registered'],
    ],
    [
      'a check one day past the limit',
      { registration: { status: 'registered', checkedOn: '2026-11-05' } },
      ['registration_out_of_date'],
    ],
    [
      'no agreement recorded',
      { agreement: { startsOn: null, endsOn: null } },
      ['agreement_missing'],
    ],
    [
      'an agreement not started',
      { agreement: { startsOn: '2026-12-07', endsOn: null } },
      ['agreement_not_in_force'],
    ],
    [
      'an agreement that ended',
      { agreement: { startsOn: '2025-01-01', endsOn: '2026-12-05' } },
      ['agreement_not_in_force'],
    ],
  ])('closes for %s', (_label, change, expected) => {
    expect(providerGates({ ...open, ...change })).toEqual(expected);
  });

  it(`still counts a check exactly ${REGISTRATION_CHECK_MAX_AGE_DAYS} days old`, () => {
    expect(
      providerGates({ ...open, registration: { status: 'registered', checkedOn: '2026-11-06' } }),
    ).toEqual([]);
  });

  it.each([
    ['starts today', { startsOn: TODAY, endsOn: null }],
    ['ends today', { startsOn: '2026-01-01', endsOn: TODAY }],
    ['is open-ended', { startsOn: '2026-01-01', endsOn: null }],
  ])('counts an agreement that %s', (_label, agreement) => {
    expect(providerGates({ ...open, agreement })).toEqual([]);
  });

  it('lists every closed gate at once', () => {
    expect(
      providerGates({
        archived: true,
        registration: null,
        agreement: { startsOn: null, endsOn: null },
        today: TODAY,
      }),
    ).toEqual(['provider_archived', 'registration_missing', 'agreement_missing']);
  });
});

describe('provider input', () => {
  const base = { name: 'Synthetic Institute', destinationCountry: 'AU', channel: 'direct' };

  it('asks for the aggregator name when the channel is an aggregator', () => {
    expect(CreateProviderBodySchema.safeParse({ ...base, channel: 'aggregator' }).success).toBe(
      false,
    );
  });

  it('refuses a portal address that is not https', () => {
    const parsed = CreateProviderBodySchema.safeParse({
      ...base,
      portalUrl: 'http://portal.synthetic.invalid',
    });
    expect(parsed.success).toBe(false);
  });

  it('refuses an agreement that ends before it starts', () => {
    const parsed = CreateProviderBodySchema.safeParse({
      ...base,
      agreementStartsOn: '2026-02-01',
      agreementEndsOn: '2026-01-31',
    });
    expect(parsed.success).toBe(false);
  });

  it('asks for the code when a check found the provider registered', () => {
    const parsed = RecordRegistrationCheckBodySchema.safeParse({
      status: 'registered',
      sourceUrl: 'https://register.synthetic.invalid/provider',
      checkedOn: TODAY,
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts a not-registered finding without a code', () => {
    const parsed = RecordRegistrationCheckBodySchema.safeParse({
      status: 'not_registered',
      sourceUrl: 'https://register.synthetic.invalid/search',
      checkedOn: TODAY,
    });
    expect(parsed.success).toBe(true);
  });
});
