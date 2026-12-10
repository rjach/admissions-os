import { CONSENT_GIVEN_BY_PATH, type ConsentSummary, type GiveConsentBody } from '@aos/shared';
import { requireOrgId } from '../../platform/context';
import type { Database, TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { CONSENT_NOTICE, MESSAGE_READING_NOTICE_VERSION, NOTICE_VERSIONS } from './consent-notice';

/**
 * Consent records (founder's decision, area 8). A record is never changed
 * except to record its withdrawal. The current consent is the student's
 * latest record, if it is not withdrawn: a new consent after a withdrawal
 * counts again. The onboarding gate and AI reading both read it.
 */

const STALE_NOTICE = 'The notice has changed. Read the new version and consent again';
const NOTHING_TO_WITHDRAW = 'There is no consent to withdraw';
const NOTHING_TO_CHANGE = 'There is no consent to change';
const CHOICE_UNCHANGED = 'The AI reading choice is already this';
const GUARDIAN_REQUIRED =
  'The student is under 18 by the recorded date of birth. A parent or guardian gives consent';

/** Below this age on the day of consent, a parent or guardian consents for the student. */
export const ADULT_AGE_YEARS = 18;
/** `YYYY-MM-DD`: the length of the day part of an ISO timestamp. */
const ISO_DAY_LENGTH = 10;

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

/**
 * Whether a person born on a date is under 18 on the UTC day of `on`. Dates
 * compare as `YYYY-MM-DD` strings, so the 18th birthday itself counts as 18. A
 * birthday on 29 February turns 18 on 1 March in a year without one.
 *
 * @param dateOfBirth - AD date `YYYY-MM-DD`, as stored
 * @param on - The moment of consent
 * @returns true while the 18th birthday has not been reached
 */
export function isUnderAdultAge(dateOfBirth: string, on: Date): boolean {
  const birthYear = Number(dateOfBirth.slice(0, 4));
  const adultBirthday = `${String(birthYear + ADULT_AGE_YEARS).padStart(4, '0')}${dateOfBirth.slice(4)}`;
  return on.toISOString().slice(0, ISO_DAY_LENGTH) < adultBirthday;
}

/**
 * Refuses consent given by the student themselves when their recorded date of
 * birth shows them under 18 on the day. No recorded date: allowed, because the
 * consultancy has not yet recorded one and the notice tells a minor to ask a
 * guardian. The date never reaches the error or a log.
 *
 * @throws AppError invalid_input on `body.givenBy`
 */
function assertMayConsentForThemselves(
  student: ConsentStudent,
  givenBy: GiveConsentBody['givenBy'],
  now: Date,
): void {
  if (givenBy !== 'student' || student.dateOfBirth === null) return;
  if (!isUnderAdultAge(student.dateOfBirth, now)) return;
  throw new AppError('invalid_input', GUARDIAN_REQUIRED, {
    issues: [{ path: CONSENT_GIVEN_BY_PATH, message: GUARDIAN_REQUIRED }],
    logContext: { studentId: student.studentId },
  });
}

/**
 * The student a consent is for: the organisation (from the actor or session),
 * a student already loaded through the tenant client and within scope, and
 * their date of birth opened for the age check (null when not recorded).
 */
export interface ConsentStudent {
  orgId: string;
  studentId: string;
  dateOfBirth: string | null;
}

/** Who recorded a consent: the student in the portal, or a member from paper. */
export type ConsentSource =
  { channel: 'portal'; portalAccountId: string } | { channel: 'paper'; recordedByMemberId: string };

/**
 * Records a consent to the current notice. Call inside the change's transaction.
 *
 * @param student - See ConsentStudent
 * @param body - Validated: both required ticks are true, a guardian's name only for a guardian
 * @returns The new record's ID
 * @throws AppError conflict when the body names another notice version than the current one;
 *   invalid_input when the student gives it themselves and is under 18 by the recorded date
 */
export async function recordConsent(
  db: TenantTransaction,
  student: ConsentStudent,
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
  assertMayConsentForThemselves(student, body.givenBy, now);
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
 * Changes only the AI reading choice: records a new consent to the current
 * notice with the same required ticks, giver and guardian name as the
 * current one. The new record becomes the current consent; the old one stays
 * as it was, as evidence. A consent to an older notice is not carried over:
 * the student reads the new notice and consents again instead.
 *
 * @param student - See ConsentStudent
 * @returns The new record's ID
 * @throws AppError conflict when no consent stands, it is to an older notice, or the choice
 *   is already this; invalid_input as recordConsent
 */
export async function changeAiReadingChoice(
  db: TenantTransaction,
  student: ConsentStudent,
  aiReadingAccepted: boolean,
  source: ConsentSource,
  now: Date,
): Promise<string> {
  const latest = await db.consentRecord.findFirst({
    where: { studentId: student.studentId },
    orderBy: { id: 'desc' },
    select: { ...CONSENT_FIELDS, guardianName: true },
  });
  const refuse = (message: string) =>
    new AppError('conflict', message, { logContext: { studentId: student.studentId } });
  if (latest?.withdrawnAt !== null) throw refuse(NOTHING_TO_CHANGE);
  if (latest.noticeVersion !== currentNoticeVersion()) throw refuse(STALE_NOTICE);
  if (latest.aiReadingAccepted === aiReadingAccepted) throw refuse(CHOICE_UNCHANGED);
  // Every stored consent has both required ticks; anything else is not a consent to carry over.
  if (!latest.servicePurposeAccepted || !latest.crossBorderAccepted) {
    throw refuse(NOTHING_TO_CHANGE);
  }
  return recordConsent(
    db,
    student,
    {
      noticeVersion: latest.noticeVersion,
      servicePurposeAccepted: true,
      crossBorderAccepted: true,
      aiReadingAccepted,
      givenBy: latest.givenBy,
      ...(latest.guardianName === null ? {} : { guardianName: latest.guardianName }),
    },
    source,
    now,
  );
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
 * AI purposes that read WhatsApp messages. Only notices from
 * MESSAGE_READING_NOTICE_VERSION on asked for that, so an older consent does
 * not cover them. Every other purpose (documents) keeps the founder's decision
 * that a consent to an older notice still counts.
 */
export const MESSAGE_READING_AI_PURPOSES: ReadonlySet<string> = new Set([
  'inbox.reply_suggestion',
  'inbox.summary',
]);

/**
 * Whether the notice a consent was given to asked for AI reading for this
 * purpose. An unknown version covers nothing (fail closed).
 *
 * @param noticeVersion - The version stored on the consent record
 * @param purposeId - The AI purpose about to run
 * @returns true when that notice named this kind of AI reading
 */
export function noticeCoversAiPurpose(noticeVersion: string, purposeId: string): boolean {
  const position = NOTICE_VERSIONS.indexOf(noticeVersion);
  if (position === -1) return false;
  if (!MESSAGE_READING_AI_PURPOSES.has(purposeId)) return true;
  return position >= NOTICE_VERSIONS.indexOf(MESSAGE_READING_NOTICE_VERSION);
}

/**
 * The AI gateway's consent check: true only with a current consent that
 * includes sending data abroad and AI reading, given to a notice that asked
 * for AI reading of what this purpose reads. Runs in the caller's tenant
 * context (a request or a job), and fails closed when the organisation it is
 * asked about is not that context's.
 *
 * @param db - The database; only its tenant client is used
 * @returns The check the gateway asks before any purpose about a student
 */
export function createAiConsentCheck(db: Pick<Database, 'tenant'>) {
  return async (input: {
    orgId: string;
    studentId: string;
    purposeId: string;
  }): Promise<boolean> => {
    if (requireOrgId('ai.consent') !== input.orgId) return false;
    const latest = await findLatestConsent(db.tenant, input.studentId);
    return (
      isCurrent(latest) &&
      latest.crossBorderAccepted &&
      latest.aiReadingAccepted &&
      noticeCoversAiPurpose(latest.noticeVersion, input.purposeId)
    );
  };
}
