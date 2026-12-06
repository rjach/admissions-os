import type { FeatureFlag, FlagListQuery, SetFlagBody } from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { notFound } from '../../platform/errors';
import { GLOBAL_FLAG_TARGET } from '../../platform/flags/feature-flags';

const FLAG_FIELDS = {
  id: true,
  key: true,
  scope: true,
  targetOrganisationId: true,
  enabled: true,
  updatedAt: true,
} as const;

function toFlag(row: {
  id: string;
  key: string;
  scope: 'global' | 'tenant';
  targetOrganisationId: string;
  enabled: boolean;
  updatedAt: Date;
}): FeatureFlag {
  return {
    id: row.id,
    key: row.key,
    scope: row.scope,
    organisationId: row.scope === 'tenant' ? row.targetOrganisationId : null,
    enabled: row.enabled,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * One page of flags: every flag, or one organisation's.
 *
 * @param db - The admin client
 * @param query - Organisation filter, cursor and limit
 */
export async function listFlags(
  db: AdminTransaction,
  query: FlagListQuery,
): Promise<{ items: FeatureFlag[]; nextCursor: string | null }> {
  const rows = await db.featureFlag.findMany({
    where: {
      ...(query.organisationId ? { targetOrganisationId: query.organisationId } : {}),
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    },
    orderBy: { id: 'asc' },
    take: query.limit + 1,
    select: FLAG_FIELDS,
  });
  const page = rows.slice(0, query.limit);
  return {
    items: page.map(toFlag),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export interface FlagChange {
  flagId: string;
  organisationId: string | null;
}

/**
 * Turns a flag on or off, creating it the first time. A tenant flag needs an
 * organisation that exists.
 *
 * @throws AppError not_found for an unknown organisation
 */
export async function setFlag(
  db: AdminTransaction,
  body: SetFlagBody,
  staffId: string,
): Promise<FlagChange> {
  const organisationId = body.organisationId ?? null;
  if (organisationId) {
    const organisation = await db.organisation.findUnique({
      where: { id: organisationId },
      select: { id: true },
    });
    if (!organisation) throw notFound('Organisation', { organisationId });
  }
  const target = organisationId ?? GLOBAL_FLAG_TARGET;
  const flag = await db.featureFlag.upsert({
    where: { key_targetOrganisationId: { key: body.key, targetOrganisationId: target } },
    create: {
      key: body.key,
      scope: organisationId ? 'tenant' : 'global',
      targetOrganisationId: target,
      enabled: body.enabled,
      changedByStaffId: staffId,
    },
    update: { enabled: body.enabled, changedByStaffId: staffId },
    select: { id: true },
  });
  return { flagId: flag.id, organisationId };
}
