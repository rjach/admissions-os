import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import {
  canMoveOrganisationDataRequest,
  emailDomainOf,
  FREE_EMAIL_DOMAINS,
  isEmailDomainAllowed,
  isOrganisationDataRequestOverdue,
  MAX_ALLOWED_EMAIL_DOMAINS,
  ORGANISATION_EXPORT_EXCLUSION_KINDS,
  ORGANISATION_EXPORT_EXCLUSIONS,
  RETENTION_SCHEDULE_SOURCE,
  UpdateSecuritySettingsBodySchema,
} from './organisation-data';

const NOW = new Date('2026-12-10T10:00:00Z');

const settings = (overrides: Record<string, unknown> = {}) => ({
  staffIdleTimeoutHours: 8,
  allowedEmailDomains: ['consultancy.synthetic.invalid'],
  ...overrides,
});

describe('UpdateSecuritySettingsBodySchema', () => {
  it.each([1, 4, 8, 12])('accepts an idle timeout of %s hours', (hours) => {
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ staffIdleTimeoutHours: hours }))
        .success,
    ).toBe(true);
  });

  it.each([0, 2, 13, 24, 168, '8'])('refuses an idle timeout of %s', (hours) => {
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ staffIdleTimeoutHours: hours }))
        .success,
    ).toBe(false);
  });

  it('lowercases and trims each domain', () => {
    const parsed = z.parse(
      UpdateSecuritySettingsBodySchema,
      settings({ allowedEmailDomains: ['  Consultancy.Synthetic.Invalid '] }),
    );
    expect(parsed.allowedEmailDomains).toEqual(['consultancy.synthetic.invalid']);
  });

  it('accepts an empty list, which allows every domain', () => {
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ allowedEmailDomains: [] })).success,
    ).toBe(true);
  });

  it.each([
    ['a wildcard', '*.synthetic.invalid'],
    ['an address', 'someone@synthetic.invalid'],
    ['a single label', 'localhost'],
    ['a port', 'synthetic.invalid:443'],
    ['a trailing dot', 'synthetic.invalid.'],
    ['a scheme', 'https://synthetic.invalid'],
    ['a leading hyphen', '-synthetic.invalid'],
    ['a numeric top level', 'synthetic.123'],
    ['a space inside', 'synthetic .invalid'],
  ])('refuses %s', (_case, domain) => {
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ allowedEmailDomains: [domain] }))
        .success,
    ).toBe(false);
  });

  it.each(FREE_EMAIL_DOMAINS)('refuses the free email provider %s', (domain) => {
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ allowedEmailDomains: [domain] }))
        .success,
    ).toBe(false);
  });

  it('refuses a free email provider typed in capitals with spaces', () => {
    expect(
      z.safeParse(
        UpdateSecuritySettingsBodySchema,
        settings({ allowedEmailDomains: ['  GMail.COM '] }),
      ).success,
    ).toBe(false);
  });

  it('accepts a subdomain of nothing free, such as a consultancy’s own domain', () => {
    expect(
      z.safeParse(
        UpdateSecuritySettingsBodySchema,
        settings({ allowedEmailDomains: ['mail.consultancy.synthetic.invalid'] }),
      ).success,
    ).toBe(true);
  });

  it('refuses the same domain twice, even in different case', () => {
    const domains = ['synthetic.invalid', 'SYNTHETIC.invalid'];
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ allowedEmailDomains: domains }))
        .success,
    ).toBe(false);
  });

  it(`accepts ${String(MAX_ALLOWED_EMAIL_DOMAINS)} domains and refuses one more`, () => {
    const domains = Array.from(
      { length: MAX_ALLOWED_EMAIL_DOMAINS + 1 },
      (_v, index) => `d${String(index)}.synthetic.invalid`,
    );
    expect(
      z.safeParse(
        UpdateSecuritySettingsBodySchema,
        settings({ allowedEmailDomains: domains.slice(0, -1) }),
      ).success,
    ).toBe(true);
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ allowedEmailDomains: domains }))
        .success,
    ).toBe(false);
  });

  it('refuses an unknown key, such as an organisation', () => {
    expect(
      z.safeParse(UpdateSecuritySettingsBodySchema, settings({ orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }))
        .success,
    ).toBe(false);
  });
});

describe('isEmailDomainAllowed', () => {
  it.each([
    ['nobody@synthetic.invalid', [], true],
    ['nobody@synthetic.invalid', ['synthetic.invalid'], true],
    ['Nobody@SYNTHETIC.invalid', ['synthetic.invalid'], true],
    ['nobody@other.invalid', ['synthetic.invalid'], false],
    ['nobody@sub.synthetic.invalid', ['synthetic.invalid'], false],
    ['nobody@synthetic.invalid.other.invalid', ['synthetic.invalid'], false],
  ] as const)('%s against %j is %s', (email, domains, allowed) => {
    expect(isEmailDomainAllowed(email, domains)).toBe(allowed);
  });

  it('reads the domain after the last @', () => {
    expect(emailDomainOf('"a@b"@Synthetic.Invalid')).toBe('synthetic.invalid');
  });
});

describe('organisation data request transitions', () => {
  it.each([
    ['export', 'requested', 'in_progress', true],
    ['export', 'in_progress', 'ready', true],
    ['export', 'in_progress', 'failed', true],
    ['export', 'ready', 'completed', true],
    ['export', 'requested', 'withdrawn', false],
    ['export', 'completed', 'ready', false],
    ['deletion', 'requested', 'withdrawn', true],
    ['deletion', 'requested', 'completed', true],
    ['deletion', 'withdrawn', 'requested', false],
    ['deletion', 'requested', 'ready', false],
  ] as const)('%s: %s to %s is %s', (kind, from, to, allowed) => {
    expect(canMoveOrganisationDataRequest(kind, from, to)).toBe(allowed);
  });
});

describe('isOrganisationDataRequestOverdue', () => {
  const past = new Date(NOW.getTime() - 1);
  it.each([
    ['requested', past, true],
    ['in_progress', past, true],
    ['requested', NOW, false],
    ['ready', past, false],
    ['withdrawn', past, false],
    ['completed', past, false],
  ] as const)('a %s request due %s is overdue: %s', (status, dueAt, overdue) => {
    expect(isOrganisationDataRequestOverdue({ status, dueAt }, NOW)).toBe(overdue);
  });
});

describe('ORGANISATION_EXPORT_EXCLUSIONS', () => {
  it.each(ORGANISATION_EXPORT_EXCLUSION_KINDS)('%s says what and why in full sentences', (kind) => {
    const { what, why } = ORGANISATION_EXPORT_EXCLUSIONS[kind];
    expect(what).toMatch(/^[A-Z].*\.$/);
    expect(why).toMatch(/^[A-Z].*\.$/);
  });

  it('names no internal model or field, which an owner would not know', () => {
    const text = Object.values(ORGANISATION_EXPORT_EXCLUSIONS)
      .map(({ what, why }) => `${what} ${why}`)
      .join(' ');
    expect(text).not.toMatch(/[a-z](?:Sealed|Hash|Id)\b/);
  });
});

describe('RETENTION_SCHEDULE_SOURCE', () => {
  it('is in plain words, with no internal file path', () => {
    expect(RETENTION_SCHEDULE_SOURCE).not.toMatch(/docs\/|\.md\b/);
    expect(RETENTION_SCHEDULE_SOURCE).toMatch(
      /^Admissions OS retention schedule, \d{1,2} \w+ \d{4}\./,
    );
  });
});
