import { describe, expect, it, vi } from 'vitest';
import { runWithContext, type Actor } from '../../platform/context';
import type { Database, TenantTransaction } from '../../platform/db/database';
import { CONSENT_NOTICE } from './consent-notice';
import {
  changeAiReadingChoice,
  createAiConsentCheck,
  isUnderAdultAge,
  recordConsent,
  withdrawConsent,
} from './consent.service';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const STUDENT = 'cccccccccccccccccccccccc';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const JOB_ACTOR: Actor = { userId: 'system', orgId: ORG_A, role: 'front_desk', branchIds: [] };

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dddddddddddddddddddddddd',
    noticeVersion: CONSENT_NOTICE.version,
    servicePurposeAccepted: true,
    crossBorderAccepted: true,
    aiReadingAccepted: true,
    givenBy: 'student',
    channel: 'portal',
    acceptedAt: NOW,
    withdrawnAt: null,
    ...overrides,
  };
}

function fakeConsents(latest: unknown) {
  const consentRecord = {
    findFirst: vi.fn().mockResolvedValue(latest),
    create: vi.fn().mockResolvedValue({ id: 'new' }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const tenant = { consentRecord } as unknown as TenantTransaction;
  return { tenant, consentRecord, db: { tenant } as unknown as Database };
}

describe('createAiConsentCheck', () => {
  const ask = (latest: unknown, orgId = ORG_A) => {
    const { db } = fakeConsents(latest);
    return runWithContext({ requestId: 'r', actor: JOB_ACTOR }, () =>
      createAiConsentCheck(db)({ orgId, studentId: STUDENT }),
    );
  };

  it('allows AI with a current consent to AI reading and sending data abroad', async () => {
    expect(await ask(record())).toBe(true);
  });

  it.each([
    ['no consent', null],
    ['a withdrawn consent', record({ withdrawnAt: NOW })],
    ['a consent without AI reading', record({ aiReadingAccepted: false })],
    ['a consent without sending data abroad', record({ crossBorderAccepted: false })],
  ])('refuses AI with %s', async (_case, latest) => {
    expect(await ask(latest)).toBe(false);
  });

  it('refuses a question about another organisation than the context’s', async () => {
    expect(await ask(record(), ORG_B)).toBe(false);
  });

  it('reads the latest record of that student only', async () => {
    const { db, consentRecord } = fakeConsents(record());
    await runWithContext({ requestId: 'r', actor: JOB_ACTOR }, () =>
      createAiConsentCheck(db)({ orgId: ORG_A, studentId: STUDENT }),
    );
    expect(consentRecord.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: STUDENT }, orderBy: { id: 'desc' } }),
    );
  });
});

describe('recordConsent', () => {
  const body = {
    noticeVersion: CONSENT_NOTICE.version,
    servicePurposeAccepted: true as const,
    crossBorderAccepted: true as const,
    aiReadingAccepted: false,
    givenBy: 'student' as const,
  };

  it('refuses a consent to a notice version that is not current', async () => {
    const { tenant, consentRecord } = fakeConsents(null);
    await expect(
      recordConsent(
        tenant,
        { orgId: ORG_A, studentId: STUDENT, dateOfBirth: null },
        { ...body, noticeVersion: 'older' },
        { channel: 'portal', portalAccountId: 'p' },
        NOW,
      ),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(consentRecord.create).not.toHaveBeenCalled();
  });
});

// NOW is 2026-12-08. Synthetic dates of birth only.
const SEVENTEEN_YEARS_364_DAYS = '2008-12-09';
const EXACTLY_EIGHTEEN = '2008-12-08';

describe('isUnderAdultAge', () => {
  it.each([
    ['17 years and 364 days', SEVENTEEN_YEARS_364_DAYS, NOW, true],
    ['18 on the day', EXACTLY_EIGHTEEN, NOW, false],
    ['18 and a day', '2008-12-07', NOW, false],
    ['29 February birthday, 28 February', '2008-02-29', new Date('2026-02-28T23:59:59Z'), true],
    ['29 February birthday, 1 March', '2008-02-29', new Date('2026-03-01T00:00:00Z'), false],
  ])('%s', (_case, dateOfBirth, on, under) => {
    expect(isUnderAdultAge(dateOfBirth, on)).toBe(under);
  });
});

describe('recordConsent for a student under 18', () => {
  const body = {
    noticeVersion: CONSENT_NOTICE.version,
    servicePurposeAccepted: true as const,
    crossBorderAccepted: true as const,
    aiReadingAccepted: false,
  };
  const give = (dateOfBirth: string | null, giver: Record<string, string>) => {
    const fake = fakeConsents(null);
    const result = recordConsent(
      fake.tenant,
      { orgId: ORG_A, studentId: STUDENT, dateOfBirth },
      { ...body, givenBy: 'student', ...giver },
      { channel: 'portal', portalAccountId: 'p' },
      NOW,
    );
    return { result, consentRecord: fake.consentRecord };
  };

  it('refuses the student’s own consent at 17 years and 364 days, without the date', async () => {
    const { result, consentRecord } = give(SEVENTEEN_YEARS_364_DAYS, {});
    const error: unknown = await result.catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'invalid_input',
      issues: [{ path: 'body.givenBy' }],
    });
    expect(JSON.stringify(error)).not.toContain(SEVENTEEN_YEARS_364_DAYS);
    expect(consentRecord.create).not.toHaveBeenCalled();
  });

  it('records the student’s own consent on their 18th birthday', async () => {
    await expect(give(EXACTLY_EIGHTEEN, {}).result).resolves.toBe('new');
  });

  it('records the student’s own consent when no date of birth is recorded', async () => {
    await expect(give(null, {}).result).resolves.toBe('new');
  });

  it('records a guardian’s consent for a student under 18', async () => {
    const guardian = { givenBy: 'guardian', guardianName: 'Synthetic Guardian' };
    await expect(give(SEVENTEEN_YEARS_364_DAYS, guardian).result).resolves.toBe('new');
  });
});

describe('changeAiReadingChoice', () => {
  const change = (
    latest: unknown,
    aiReadingAccepted: boolean,
    dateOfBirth: string | null = null,
  ) => {
    const fake = fakeConsents(latest);
    const result = changeAiReadingChoice(
      fake.tenant,
      { orgId: ORG_A, studentId: STUDENT, dateOfBirth },
      aiReadingAccepted,
      { channel: 'portal', portalAccountId: 'p' },
      NOW,
    );
    return { result, consentRecord: fake.consentRecord };
  };

  it('records a new consent with the same ticks, giver and guardian name', async () => {
    const latest = record({
      aiReadingAccepted: true,
      givenBy: 'guardian',
      guardianName: 'Synthetic Guardian',
      channel: 'paper',
    });
    const { result, consentRecord } = change(latest, false);
    await expect(result).resolves.toBe('new');
    expect(consentRecord.create.mock.calls[0]?.[0]).toMatchObject({
      data: {
        noticeVersion: CONSENT_NOTICE.version,
        servicePurposeAccepted: true,
        crossBorderAccepted: true,
        aiReadingAccepted: false,
        givenBy: 'guardian',
        guardianName: 'Synthetic Guardian',
        channel: 'portal',
        portalAccountId: 'p',
      },
    });
  });

  it.each([
    ['no consent', null],
    ['a withdrawn consent', record({ withdrawnAt: NOW, guardianName: null })],
    ['a consent to an older notice', record({ noticeVersion: 'older', guardianName: null })],
    ['the same choice', record({ aiReadingAccepted: false, guardianName: null })],
  ])('refuses with %s', async (_case, latest) => {
    const { result, consentRecord } = change(latest, false);
    await expect(result).rejects.toMatchObject({ code: 'conflict' });
    expect(consentRecord.create).not.toHaveBeenCalled();
  });

  it('refuses to carry over the student’s own consent once they are known to be under 18', async () => {
    const latest = record({ aiReadingAccepted: true, guardianName: null });
    const { result } = change(latest, false, SEVENTEEN_YEARS_364_DAYS);
    await expect(result).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('withdrawConsent', () => {
  it('refuses when there is no consent', async () => {
    const { tenant } = fakeConsents(null);
    await expect(withdrawConsent(tenant, STUDENT, NOW)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses when the latest consent is already withdrawn', async () => {
    const { tenant, consentRecord } = fakeConsents(record({ withdrawnAt: NOW }));
    await expect(withdrawConsent(tenant, STUDENT, NOW)).rejects.toMatchObject({ code: 'conflict' });
    expect(consentRecord.updateMany).not.toHaveBeenCalled();
  });

  it('refuses when someone withdrew it a moment earlier', async () => {
    const { tenant, consentRecord } = fakeConsents(record());
    consentRecord.updateMany.mockResolvedValue({ count: 0 });
    await expect(withdrawConsent(tenant, STUDENT, NOW)).rejects.toMatchObject({ code: 'conflict' });
  });
});
