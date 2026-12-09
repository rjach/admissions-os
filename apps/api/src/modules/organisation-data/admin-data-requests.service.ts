import {
  isOrganisationDataRequestOverdue,
  type AdminOrganisationDataRequest,
  type AdminOrganisationDataRequestListQuery,
} from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';

/**
 * Organisations' export and deletion requests as Admissions OS sees them in
 * the admin portal: status and dates only. Never a student's data request,
 * never the export file. Read only in Release 1: deletion is carried out by
 * the retention service once it exists.
 */

/**
 * Requests newest first, across organisations or for one. There is no index
 * across organisations (every tenant index starts with orgId), so the list
 * walks IDs; fine for how rarely organisations ask.
 *
 * @param db - The admin client
 * @param query - Optional organisation, kind and status; cursor and limit
 * @param now - Decides overdue
 */
export async function listAdminOrganisationDataRequests(
  db: AdminTransaction,
  query: AdminOrganisationDataRequestListQuery,
  now: Date,
): Promise<{ items: AdminOrganisationDataRequest[]; nextCursor: string | null }> {
  // The admin client, not the tenant client: the admin chooses which organisation to look at.
  const { organisationId } = query;
  const rows = await db.organisationDataRequest.findMany({
    where: {
      ...(organisationId ? { orgId: organisationId } : {}),
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: { id: true, orgId: true, kind: true, status: true, requestedAt: true, dueAt: true },
  });
  const page = rows.slice(0, query.limit);
  const organisationIds = [...new Set(page.map((row) => row.orgId))];
  const organisations = await db.organisation.findMany({
    where: { id: { in: organisationIds } },
    select: { id: true, name: true },
  });
  const nameById = new Map(
    organisations.map((organisation) => [organisation.id, organisation.name]),
  );
  return {
    items: page.map((row) => ({
      id: row.id,
      organisationId: row.orgId,
      organisationName: nameById.get(row.orgId) ?? '',
      kind: row.kind,
      status: row.status,
      requestedAt: row.requestedAt.toISOString(),
      dueAt: row.dueAt.toISOString(),
      overdue: isOrganisationDataRequestOverdue(row, now),
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}
