import type { GiveConsentBody, PortalMe } from '@aos/shared';
import type { StudentActor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import type { FieldKey } from '../../platform/field-encryption';
import {
  changeAiReadingChoice,
  currentNoticeVersion,
  findLatestConsent,
  isCurrent,
  recordConsent,
  withdrawConsent,
  type ConsentStudent,
} from '../consent';
import { readDateOfBirthForCheck } from '../students';
import { ensureCounsellorTask } from './counsellor-task';
import { portalSignInPath, portalSignInUrl } from './portal-accounts.service';

/**
 * What the signed-in student reads and does about their own record. Every
 * function takes the student from the session; no ID comes from input.
 */

/**
 * The portal's greeting and status: first name, language, the consultancy's
 * name, the student's sign-in link, the stage and the consent state.
 *
 * @param portalOrigin - PORTAL_ORIGIN; when unset the link is only the path
 * @throws AppError not_found if the student record has gone
 */
export async function readPortalMe(
  db: TenantTransaction,
  directory: DirectoryDb,
  student: StudentActor,
  portalOrigin: string | undefined,
): Promise<PortalMe> {
  const record = await db.student.findUnique({
    where: { id: student.studentId },
    select: { fullName: true, preferredLanguage: true, stage: true },
  });
  if (!record) throw notFound('Student', { studentId: student.studentId });
  const organisation = await directory.organisation.findUnique({
    where: { id: student.orgId },
    select: { name: true },
  });
  const consent = await findLatestConsent(db, student.studentId);
  const current = isCurrent(consent) ? consent : null;
  return {
    firstName: record.fullName.trim().split(/\s+/)[0] ?? '',
    preferredLanguage: record.preferredLanguage,
    organisationName: organisation?.name ?? '',
    signInUrl: portalSignInUrl(portalOrigin, student.orgId) ?? portalSignInPath(student.orgId),
    stage: record.stage,
    consent: {
      current: current !== null,
      noticeVersion: current?.noticeVersion ?? null,
      aiReadingAccepted: current?.aiReadingAccepted ?? false,
      currentNoticeVersion: currentNoticeVersion(),
    },
  };
}

/** The counsellor's task when consent is withdrawn. Fixed text, no personal data. */
export const CONSENT_WITHDRAWN_TASK_TITLE = 'Consent withdrawn: review the file';

/** The session's student, with the date of birth opened for the under-18 check. */
async function consentStudent(
  db: TenantTransaction,
  fieldKey: FieldKey,
  student: StudentActor,
): Promise<ConsentStudent> {
  const self = { orgId: student.orgId, studentId: student.studentId };
  return { ...self, dateOfBirth: await readDateOfBirthForCheck(db, fieldKey, self) };
}

/**
 * The student's consent, given in the portal to the current notice.
 *
 * @throws AppError conflict for a notice version that is not current; invalid_input when the
 *   student gives it themselves and is under 18 by the recorded date of birth
 */
export async function givePortalConsent(
  db: TenantTransaction,
  fieldKey: FieldKey,
  student: StudentActor,
  body: GiveConsentBody,
  now: Date,
): Promise<{ studentId: string; consentId: string }> {
  const consentId = await recordConsent(
    db,
    await consentStudent(db, fieldKey, student),
    body,
    { channel: 'portal', portalAccountId: student.portalAccountId },
    now,
  );
  return { studentId: student.studentId, consentId };
}

/**
 * Changes only the AI reading choice of the student's current consent, from
 * the portal. See changeAiReadingChoice.
 *
 * @throws AppError conflict without a current consent to the current notice, or when the
 *   choice is already this; invalid_input as givePortalConsent
 */
export async function changePortalAiReading(
  db: TenantTransaction,
  fieldKey: FieldKey,
  student: StudentActor,
  aiReadingAccepted: boolean,
  now: Date,
): Promise<{ studentId: string; consentId: string }> {
  const consentId = await changeAiReadingChoice(
    db,
    await consentStudent(db, fieldKey, student),
    aiReadingAccepted,
    { channel: 'portal', portalAccountId: student.portalAccountId },
    now,
  );
  return { studentId: student.studentId, consentId };
}

/**
 * Withdraws the student's current consent, from the portal, and gives the
 * counsellor one open task to review the file: a student past onboarding is
 * not moved back, so a person decides what happens next.
 *
 * @throws AppError conflict when no consent stands; not_found when the student record has gone
 */
export async function withdrawPortalConsent(
  db: TenantTransaction,
  student: StudentActor,
  now: Date,
): Promise<{ studentId: string; consentId: string }> {
  const record = await db.student.findUnique({
    where: { id: student.studentId },
    select: { id: true, branchId: true, counsellorMemberId: true },
  });
  if (!record) throw notFound('Student', { studentId: student.studentId });
  const consentId = await withdrawConsent(db, record.id, now);
  await ensureCounsellorTask(db, student.orgId, record, CONSENT_WITHDRAWN_TASK_TITLE, now);
  return { studentId: record.id, consentId };
}
