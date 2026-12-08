import { describe, expect, it, vi } from 'vitest';
import { runWithContext, type Actor } from '../../platform/context';
import type { Database, TenantTransaction } from '../../platform/db/database';
import { CONSENT_NOTICE } from './consent-notice';
import { createAiConsentCheck, recordConsent, withdrawConsent } from './consent.service';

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
        { orgId: ORG_A, studentId: STUDENT },
        { ...body, noticeVersion: 'older' },
        { channel: 'portal', portalAccountId: 'p' },
        NOW,
      ),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(consentRecord.create).not.toHaveBeenCalled();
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
