import {
  DEFAULT_STAFF_IDLE_TIMEOUT_HOURS,
  isStaffIdleTimeoutHours,
  OPEN_ORGANISATION_DATA_REQUEST_STATUSES,
  type SecuritySettings,
  type UpdateSecuritySettingsBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';

/**
 * `/settings/security`: two-factor (always required, no setting), the staff
 * idle timeout (an owner may only shorten it; session.ts applies it) and the
 * allowed email domains for new invites (members.service applies them).
 */

const OPEN_STUDENT_DATA_REQUEST = 'open';

/**
 * The organisation's security settings, with counts of open data requests.
 *
 * @param db - The tenant client
 */
export async function readSecuritySettings(db: TenantTransaction): Promise<SecuritySettings> {
  const [profile, openStudentDataRequests, openOrganisationDataRequests] = await Promise.all([
    db.organisationProfile.findFirst({
      select: { staffIdleTimeoutHours: true, allowedEmailDomains: true },
    }),
    db.dataRequest.count({ where: { status: OPEN_STUDENT_DATA_REQUEST } }),
    db.organisationDataRequest.count({
      where: { status: { in: [...OPEN_ORGANISATION_DATA_REQUEST_STATUSES] } },
    }),
  ]);
  const storedHours = profile?.staffIdleTimeoutHours;
  return {
    twoFactorRequired: true,
    staffIdleTimeoutHours: isStaffIdleTimeoutHours(storedHours)
      ? storedHours
      : DEFAULT_STAFF_IDLE_TIMEOUT_HOURS,
    defaultStaffIdleTimeoutHours: DEFAULT_STAFF_IDLE_TIMEOUT_HOURS,
    allowedEmailDomains: profile?.allowedEmailDomains ?? [],
    openStudentDataRequests,
    openOrganisationDataRequests,
  };
}

/**
 * Replaces the idle timeout and the allowed domains. Sessions already idle
 * longer than a new, shorter timeout end on their next request; no other
 * session ends. Existing members are not affected by the domain list.
 *
 * @param db - The tenant client in the route's transaction
 * @param actor - The owner
 * @param body - Validated: an allowed timeout and at most 10 lowercase domains
 */
export async function updateSecuritySettings(
  db: TenantTransaction,
  actor: Actor,
  body: UpdateSecuritySettingsBody,
): Promise<{ organisationId: string }> {
  const data = {
    staffIdleTimeoutHours: body.staffIdleTimeoutHours,
    allowedEmailDomains: body.allowedEmailDomains,
  };
  const existing = await db.organisationProfile.findFirst({ select: { id: true } });
  if (existing) {
    await db.organisationProfile.update({ where: { id: existing.id }, data, select: { id: true } });
  } else {
    await db.organisationProfile.create({
      data: { ...data, orgId: actor.orgId },
      select: { id: true },
    });
  }
  return { organisationId: actor.orgId };
}
