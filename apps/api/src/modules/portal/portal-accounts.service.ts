import type { GiveConsentBody, PortalAccountStatus, StudentPortalStatus } from '@aos/shared';
import { createToken, hashToken } from '../../platform/auth/tokens';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { revokePortalSessions } from '../../platform/portal-auth/portal-session';
import { formatPortalToken } from '../../platform/portal-auth/portal-token';
import { currentNoticeVersion, findLatestConsent, isCurrent, recordConsent } from '../consent';
import type { FieldKey } from '../../platform/field-encryption';
import { loadVisibleStudent, readDateOfBirthForCheck } from '../students';

/**
 * What staff do with a student's portal account, on the student record
 * (founder's decision, area 8). Every function loads the student through the
 * person's scope first: a counsellor reaches only students they counsel, a
 * branch manager only their branches' students. Anything else is "not found".
 */

const HOUR_MS = 60 * 60_000;
/** A portal invite link stops working after this long. */
export const PORTAL_INVITE_LIFETIME_MS = 72 * HOUR_MS;
/** How often one account's invite may be sent again within the resend window. */
export const MAX_PORTAL_INVITE_RESENDS = 5;
export const PORTAL_INVITE_RESEND_WINDOW_MS = 24 * HOUR_MS;
/** The portal page that opens an invite. The token goes in the fragment, never to a server log. */
const PORTAL_INVITE_PATH = '/invite';
/** The portal page where a student signs in again: `/sign-in/<orgId>`. */
const PORTAL_SIGN_IN_PATH = '/sign-in';

const NO_EMAIL = 'Add the student’s email before inviting them to the portal';
const ALREADY_ACTIVE = 'This student already uses the portal';
const EMAIL_IN_USE = 'Another student’s portal account uses this email';
const RESENT_TOO_OFTEN =
  'This invite was sent again too many times in the last day. Try again later';
const ALREADY_DISABLED = 'This portal account is already disabled';
const PORTAL_OFF = 'The student portal is not set up';

/** The person acting and their membership, as every function here needs them. */
export interface StaffMember {
  actor: Actor;
  memberId: string;
}

/**
 * The path of the organisation's portal sign-in page. The organisation ID is
 * not secret (invite links carry it too); signing in needs a code sent to the
 * student's email.
 *
 * @param orgId - From the actor or the portal session, never from input
 */
export function portalSignInPath(orgId: string): string {
  return `${PORTAL_SIGN_IN_PATH}/${orgId}`;
}

/**
 * The organisation's portal sign-in link, built like the invite link.
 *
 * @param portalOrigin - PORTAL_ORIGIN, or undefined when the portal is off
 * @param orgId - From the actor or the portal session, never from input
 * @returns The link, or null when the portal is off
 */
export function portalSignInUrl(portalOrigin: string | undefined, orgId: string): string | null {
  if (!portalOrigin) return null;
  return `${new URL(portalOrigin).origin}${portalSignInPath(orgId)}`;
}

function recentResends(resentAt: readonly Date[], now: Date): Date[] {
  const windowStart = now.getTime() - PORTAL_INVITE_RESEND_WINDOW_MS;
  return resentAt.filter((sentAt) => sentAt.getTime() > windowStart);
}

async function loadStudentEmail(db: TenantTransaction, studentId: string): Promise<string> {
  const student = await db.student.findUnique({
    where: { id: studentId },
    select: { email: true },
  });
  if (!student?.email) {
    throw new AppError('conflict', NO_EMAIL, { logContext: { studentId } });
  }
  return student.email;
}

async function assertEmailFree(
  db: TenantTransaction,
  email: string,
  studentId: string,
): Promise<void> {
  // Sign-in finds an account by email within the organisation, so one email is one account.
  const taken = await db.portalAccount.count({
    where: { email, studentId: { not: studentId }, status: { in: ['invited', 'active'] } },
  });
  if (taken > 0) throw new AppError('conflict', EMAIL_IN_USE, { logContext: { studentId } });
}

/**
 * Invites a student to the portal, or sends the invite again. The student's
 * current email is copied to the account: codes go only there. The secret is
 * returned once, inside the link, and only its hash is stored.
 *
 * @param context - The time and the portal's origin (undefined when the portal is off)
 * @returns The link to pass on, and when it stops working
 * @throws AppError not_found outside scope; conflict with no email, an active account,
 *   an email another account uses, or too many resends; unavailable when the portal is off
 */
export async function invitePortalAccount(
  db: TenantTransaction,
  staff: StaffMember,
  studentId: string,
  context: { now: Date; portalOrigin: string | undefined },
): Promise<{ studentId: string; accountId: string; inviteUrl: string; expiresAt: string }> {
  const { now, portalOrigin } = context;
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, studentId);
  if (!portalOrigin) throw new AppError('unavailable', PORTAL_OFF);
  const email = await loadStudentEmail(db, student.id);
  const existing = await db.portalAccount.findFirst({
    where: { studentId: student.id },
    select: { id: true, status: true, inviteResentAt: true },
  });
  if (existing?.status === 'active') {
    throw new AppError('conflict', ALREADY_ACTIVE, { logContext: { studentId } });
  }
  await assertEmailFree(db, email, student.id);
  const resentAt = existing ? recentResends(existing.inviteResentAt, now) : [];
  if (resentAt.length >= MAX_PORTAL_INVITE_RESENDS) {
    throw new AppError('conflict', RESENT_TOO_OFTEN, { logContext: { studentId } });
  }

  const secret = createToken();
  const expiresAt = new Date(now.getTime() + PORTAL_INVITE_LIFETIME_MS);
  const invite = {
    email,
    status: 'invited' as const,
    inviteTokenHash: hashToken(secret),
    inviteExpiresAt: expiresAt,
    // Audited failures belong to one secret. The new secret starts at zero.
    inviteFailedAttemptCount: 0,
    // A code sent for an earlier invite is worth nothing for this one.
    codeHash: null,
    codeExpiresAt: null,
    codeAttemptCount: 0,
    invitedByMemberId: staff.memberId,
    disabledAt: null,
  };
  const account = existing
    ? await db.portalAccount.update({
        where: { id: existing.id },
        data: { ...invite, inviteResentAt: [...resentAt, now] },
        select: { id: true },
      })
    : await db.portalAccount.create({
        data: {
          ...invite,
          orgId: staff.actor.orgId,
          studentId: student.id,
          inviteResentAt: [],
          codeSentAt: [],
        },
        select: { id: true },
      });

  const token = formatPortalToken({ orgId: staff.actor.orgId, recordId: account.id, secret });
  return {
    studentId: student.id,
    accountId: account.id,
    inviteUrl: `${new URL(portalOrigin).origin}${PORTAL_INVITE_PATH}#token=${token}`,
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * The portal panel on the student record: the account, the sign-in link,
 * the latest consent, and whether it stands.
 *
 * @param portalOrigin - PORTAL_ORIGIN, or undefined when the portal is off
 * @throws AppError not_found outside scope
 */
export async function readPortalStatus(
  db: TenantTransaction,
  staff: StaffMember,
  studentId: string,
  portalOrigin: string | undefined,
): Promise<StudentPortalStatus> {
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, studentId);
  const account = await db.portalAccount.findFirst({
    where: { studentId: student.id },
    select: { id: true, status: true, inviteExpiresAt: true, lastSignInAt: true },
  });
  const consent = await findLatestConsent(db, student.id);
  return {
    studentId: student.id,
    account: account
      ? {
          id: account.id,
          status: account.status,
          inviteExpiresAt:
            account.status === 'invited' ? (account.inviteExpiresAt?.toISOString() ?? null) : null,
          lastSignInAt: account.lastSignInAt?.toISOString() ?? null,
        }
      : null,
    signInUrl: account ? portalSignInUrl(portalOrigin, staff.actor.orgId) : null,
    consent,
    hasCurrentConsent: isCurrent(consent),
    currentNoticeVersion: currentNoticeVersion(),
  };
}

/**
 * Disables a student's portal account: the invite and any code stop working,
 * and every session ends now. Inviting again re-opens it.
 *
 * @throws AppError not_found outside scope or with no account; conflict when already disabled
 */
export async function disablePortalAccount(
  db: TenantTransaction,
  staff: StaffMember,
  studentId: string,
  now: Date,
): Promise<{ studentId: string; accountId: string; status: PortalAccountStatus }> {
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, studentId);
  const account = await db.portalAccount.findFirst({
    where: { studentId: student.id },
    select: { id: true, status: true },
  });
  if (!account) throw notFound('Portal account', { studentId });
  const disabled = await db.portalAccount.updateMany({
    where: { id: account.id, status: { in: ['invited', 'active'] } },
    data: {
      status: 'disabled',
      disabledAt: now,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      codeHash: null,
      codeExpiresAt: null,
    },
  });
  if (disabled.count !== 1) {
    throw new AppError('conflict', ALREADY_DISABLED, { logContext: { studentId } });
  }
  await revokePortalSessions(db, account.id, now);
  return { studentId: student.id, accountId: account.id, status: 'disabled' };
}

/**
 * Records a consent given on paper. The member is named on the record.
 *
 * @throws AppError not_found outside scope; conflict for a notice version that is not current;
 *   invalid_input when given by the student and they are under 18 by the recorded date of birth
 */
export async function recordPaperConsent(
  db: TenantTransaction,
  staff: StaffMember,
  request: { studentId: string; body: GiveConsentBody; fieldKey: FieldKey },
  now: Date,
): Promise<{ studentId: string; consentId: string }> {
  const { body, fieldKey } = request;
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, request.studentId);
  const self = { orgId: staff.actor.orgId, studentId: student.id };
  const consentId = await recordConsent(
    db,
    { ...self, dateOfBirth: await readDateOfBirthForCheck(db, fieldKey, self) },
    body,
    { channel: 'paper', recordedByMemberId: staff.memberId },
    now,
  );
  return { studentId: student.id, consentId };
}
