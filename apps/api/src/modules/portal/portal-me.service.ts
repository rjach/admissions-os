import type { GiveConsentBody, PortalMe } from '@aos/shared';
import type { StudentActor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import {
  currentNoticeVersion,
  findLatestConsent,
  isCurrent,
  recordConsent,
  withdrawConsent,
} from '../consent';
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

/**
 * The student's consent, given in the portal to the current notice.
 *
 * @throws AppError conflict for a notice version that is not current
 */
export async function givePortalConsent(
  db: TenantTransaction,
  student: StudentActor,
  body: GiveConsentBody,
  now: Date,
): Promise<{ studentId: string; consentId: string }> {
  const consentId = await recordConsent(
    db,
    { orgId: student.orgId, studentId: student.studentId },
    body,
    { channel: 'portal', portalAccountId: student.portalAccountId },
    now,
  );
  return { studentId: student.studentId, consentId };
}

/**
 * Withdraws the student's current consent, from the portal.
 *
 * @throws AppError conflict when no consent stands
 */
export async function withdrawPortalConsent(
  db: TenantTransaction,
  student: StudentActor,
  now: Date,
): Promise<{ studentId: string; consentId: string }> {
  const consentId = await withdrawConsent(db, student.studentId, now);
  return { studentId: student.studentId, consentId };
}
