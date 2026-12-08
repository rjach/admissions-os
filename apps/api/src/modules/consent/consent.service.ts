import type { ConsentSummary, GiveConsentBody } from '@aos/shared';
import { requireOrgId } from '../../platform/context';
import type { Database, TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { CONSENT_NOTICE } from './consent-notice';

/**
 * Consent records (founder's decision, area 8). A record is never changed
 * except to record its withdrawal. The current consent is the student's
 * latest record, if it is not withdrawn: a new consent after a withdrawal
 * counts again. The onboarding gate and AI reading both read it.
 */

const STALE_NOTICE = 'The notice has changed. Read the new version and consent again';
const NOTHING_TO_WITHDRAW = 'There is no consent to withdraw';

const CONSENT_FIELDS = {
  id: true,
  noticeVersion: true,
  servicePurposeAccepted: true,
  crossBorderAccepted: true,
  aiReadingAccepted: true,
  givenBy: true,
  channel: true,
  acceptedAt: true,
  withdrawnAt: true,
} as const;

/** The version consent is taken against now. */
export function currentNoticeVersion(): string {
  return CONSENT_NOTICE.version;
}

/**
 * The student's latest consent record, withdrawn or not. Call with a student
 * already loaded through the tenant client and within the caller's scope.
 *
 * @returns The record for staff and the portal, or null when none exists
 */
export async function findLatestConsent(
  db: TenantTransaction,
  studentId: string,
): Promise<ConsentSummary | null> {
  const record = await db.consentRecord.findFirst({
    where: { studentId },
    orderBy: { id: 'desc' },
    select: CONSENT_FIELDS,
  });
  if (!record) return null;
  return {
    ...record,
    acceptedAt: record.acceptedAt.toISOString(),
    withdrawnAt: record.withdrawnAt?.toISOString() ?? null,
  };
}

/** Consent records a student can hold. Each is a separate act; this only stops a runaway read. */
const MAX_CONSENT_RECORDS = 200;

/**
 * Every consent record of a student, newest first, for the student's own
 * data export. Call with a student from the portal session or in scope.
 */
export async function listConsents(
  db: TenantTransaction,
  studentId: string,
): Promise<ConsentSummary[]> {
  const records = await db.consentRecord.findMany({
    where: { studentId },
    orderBy: { id: 'desc' },
    take: MAX_CONSENT_RECORDS,
    select: CONSENT_FIELDS,
  });
  return records.map((record) => ({
    ...record,
    acceptedAt: record.acceptedAt.toISOString(),
    withdrawnAt: record.withdrawnAt?.toISOString() ?? null,
  }));
}

/** @returns Whether a consent stands: the latest record exists and is not withdrawn */
export function isCurrent(consent: ConsentSummary | null): consent is ConsentSummary {
  return consent !== null && consent.withdrawnAt === null;
}

/** @returns Whether the student has a current consent (the onboarding gate) */
export async function hasCurrentConsent(
  db: TenantTransaction,
  studentId: string,
): Promise<boolean> {
  return isCurrent(await findLatestConsent(db, studentId));
}

/** Who recorded a consent: the student in the portal, or a member from paper. */
export type ConsentSource =
  { channel: 'portal'; portalAccountId: string } | { channel: 'paper'; recordedByMemberId: string };

/**
 * Records a consent to the current notice. Call inside the change's transaction.
 *
 * @param student - The organisation (from the actor) and a student already loaded through
 *   the tenant client and within scope
 * @param body - Validated: both required ticks are true, a guardian's name only for a guardian
 * @returns The new record's ID
 * @throws AppError conflict when the body names another notice version than the current one
 */
export async function recordConsent(
  db: TenantTransaction,
  student: { orgId: string; studentId: string },
  body: GiveConsentBody,
  source: ConsentSource,
  now: Date,
): Promise<string> {
  if (body.noticeVersion !== currentNoticeVersion()) {
    throw new AppError('conflict', STALE_NOTICE, {
      issues: [{ path: 'body.noticeVersion', message: STALE_NOTICE }],
      logContext: { studentId: student.studentId },
    });
  }
  const created = await db.consentRecord.create({
    data: {
      orgId: student.orgId,
      studentId: student.studentId,
      noticeVersion: body.noticeVersion,
      servicePurposeAccepted: body.servicePurposeAccepted,
      crossBorderAccepted: body.crossBorderAccepted,
      aiReadingAccepted: body.aiReadingAccepted,
      givenBy: body.givenBy,
      ...(body.guardianName === undefined ? {} : { guardianName: body.guardianName }),
      channel: source.channel,
      ...(source.channel === 'paper'
        ? { recordedByMemberId: source.recordedByMemberId }
        : { portalAccountId: source.portalAccountId }),
      acceptedAt: now,
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Withdraws the current consent. AI reading stops and the onboarding gate
 * closes at once, because both read the current consent.
 *
 * @returns The withdrawn record's ID
 * @throws AppError conflict when no consent stands, or it was withdrawn meanwhile
 */
export async function withdrawConsent(
  db: TenantTransaction,
  studentId: string,
  now: Date,
): Promise<string> {
  const latest = await findLatestConsent(db, studentId);
  if (!isCurrent(latest)) throw new AppError('conflict', NOTHING_TO_WITHDRAW);
  const withdrawn = await db.consentRecord.updateMany({
    where: {
      id: latest.id,
      // On MongoDB `{ withdrawnAt: null }` alone misses a field never written (L-003).
      OR: [{ withdrawnAt: { isSet: false } }, { withdrawnAt: null }],
    },
    data: { withdrawnAt: now },
  });
  if (withdrawn.count !== 1) throw new AppError('conflict', NOTHING_TO_WITHDRAW);
  return latest.id;
}

/**
 * The AI gateway's consent check: true only with a current consent that
 * includes sending data abroad and AI reading. Runs in the caller's tenant
 * context (a request or a job), and fails closed when the organisation it is
 * asked about is not that context's.
 *
 * @param db - The database; only its tenant client is used
 * @returns The check the gateway asks before any purpose about a student
 */
export function createAiConsentCheck(db: Pick<Database, 'tenant'>) {
  return async (input: { orgId: string; studentId: string }): Promise<boolean> => {
    if (requireOrgId('ai.consent') !== input.orgId) return false;
    const latest = await findLatestConsent(db.tenant, input.studentId);
    return isCurrent(latest) && latest.crossBorderAccepted && latest.aiReadingAccepted;
  };
}
