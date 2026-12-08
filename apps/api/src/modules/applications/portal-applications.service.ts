import type { PortalApplication } from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';

/**
 * A student's own applications for the student portal: provider, course,
 * intake, stage and the stage of a visa case opened from each. No notes,
 * references, NOC details or colleague names.
 */

/** A student has a handful of applications; this only stops a runaway read. */
export const MAX_OWN_APPLICATIONS = 100;

/**
 * The student's applications, newest first.
 *
 * @param studentId - From the portal session
 * @returns The applications and whether the list was cut
 */
export async function listOwnApplications(
  db: TenantTransaction,
  studentId: string,
): Promise<{ items: PortalApplication[]; truncated: boolean }> {
  const rows = await db.application.findMany({
    where: { studentId },
    orderBy: { id: 'desc' },
    take: MAX_OWN_APPLICATIONS + 1,
    select: { id: true, providerId: true, courseName: true, intake: true, stage: true },
  });
  const shown = rows.slice(0, MAX_OWN_APPLICATIONS);
  if (shown.length === 0) return { items: [], truncated: false };
  const applicationIds = shown.map((row) => row.id);
  const providers = await db.provider.findMany({
    where: { id: { in: [...new Set(shown.map((row) => row.providerId))] } },
    select: { id: true, name: true },
  });
  const visaCases = await db.visaCase.findMany({
    where: { studentId, applicationId: { in: applicationIds } },
    select: { applicationId: true, stage: true },
  });
  const providerNames = new Map(providers.map((provider) => [provider.id, provider.name]));
  const visaStages = new Map(visaCases.map((visaCase) => [visaCase.applicationId, visaCase.stage]));
  return {
    items: shown.map((row) => ({
      id: row.id,
      providerName: providerNames.get(row.providerId) ?? '',
      courseName: row.courseName,
      intake: row.intake,
      stage: row.stage,
      visaStage: visaStages.get(row.id) ?? null,
    })),
    truncated: rows.length > MAX_OWN_APPLICATIONS,
  };
}
