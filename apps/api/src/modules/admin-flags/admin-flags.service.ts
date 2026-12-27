import {
  KNOWN_FEATURE_FLAGS,
  type FeatureFlag,
  type FlagListQuery,
  type KnownFlagState,
  type KnownFlagsQuery,
  type SetFlagBody,
} from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError, notFound } from '../../platform/errors';
import { decideGlobalAndTenant, GLOBAL_FLAG_TARGET } from '../../platform/flags/feature-flags';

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

async function assertOrganisationExists(db: AdminTransaction, organisationId: string) {
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true },
  });
  if (!organisation) throw notFound('Organisation', { organisationId });
}

/**
 * The state of every feature the product knows, so the portal can show a
 * switch for each one. Reads at most two rows per known key: the global flag
 * and the tenant's.
 *
 * @param db - The admin client
 * @param query - The tenant to report on, if any
 * @throws AppError not_found for an unknown organisation
 */
export async function listKnownFlags(
  db: AdminTransaction,
  query: KnownFlagsQuery,
): Promise<{ items: KnownFlagState[] }> {
  const organisationId = query.organisationId ?? null;
  if (organisationId) await assertOrganisationExists(db, organisationId);
  const targets = organisationId ? [GLOBAL_FLAG_TARGET, organisationId] : [GLOBAL_FLAG_TARGET];
  const rows = await db.featureFlag.findMany({
    where: {
      key: { in: KNOWN_FEATURE_FLAGS.map((flag) => flag.key) },
      targetOrganisationId: { in: targets },
    },
    select: { key: true, targetOrganisationId: true, enabled: true },
  });
  const items = KNOWN_FEATURE_FLAGS.map(({ key }) => {
    const forKey = rows.filter((row) => row.key === key);
    const global = forKey.find((row) => row.targetOrganisationId === GLOBAL_FLAG_TARGET);
    const tenant = forKey.find((row) => row.targetOrganisationId !== GLOBAL_FLAG_TARGET);
    return {
      key,
      global: global?.enabled ?? null,
      tenant: tenant?.enabled ?? null,
      effective: organisationId ? decideGlobalAndTenant(forKey) : null,
    };
  });
  return { items };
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
  if (organisationId) await assertOrganisationExists(db, organisationId);
  const target = organisationId ?? GLOBAL_FLAG_TARGET;
  const flag = await retryableFlagWrite(() =>
    db.featureFlag.upsert({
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
    }),
  );
  return { flagId: flag.id, organisationId };
}

// Prisma's codes, read structurally: only platform/db may import the Prisma client's errors.
// P2034: the transaction lost a write conflict. P2002: the unique index refused a second new row.
const RETRYABLE_CODES = new Set(['P2034', 'P2002']);

function prismaCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

/**
 * Two admins setting the same flag at the same moment write the same row: on MongoDB the second
 * transaction loses a write conflict, or the unique index refuses its first-time create. The loser
 * is told to try again instead of getting an internal error.
 *
 * @throws AppError conflict (`retry: concurrent_change`) when another writer won
 */
async function retryableFlagWrite<TResult>(write: () => Promise<TResult>): Promise<TResult> {
  try {
    return await write();
  } catch (error) {
    if (RETRYABLE_CODES.has(String(prismaCode(error)))) {
      throw new AppError('conflict', 'Someone changed this flag at the same moment. Try again', {
        issues: [{ path: 'retry', message: 'concurrent_change' }],
      });
    }
    throw error;
  }
}
