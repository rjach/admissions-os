import { randomBytes } from 'node:crypto';
import type {
  AdminAuditEvent,
  CreateTenantBody,
  FeatureFlag,
  OrganisationStatus,
  OrganisationStatusChangeResult,
  TenantDetail,
  TenantListQuery,
  TenantSummary,
} from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError, notFound } from '../../platform/errors';
import type { ProvisionNewTenant } from '../../platform/provisioning/new-tenant';
import {
  dateOnly,
  firstBillingDate,
  namedSubscriptionPlans,
  planInForce,
  planNamesByCode,
  RAIL_CURRENCY,
  requirePlanForRail,
} from '../admin-billing';

/**
 * Tenants as the admin portal sees them: account data, IDs and counts. Never
 * student data, and no member is named except the owner contact
 * (docs/12-platform-admin.md, "The line that does not move").
 */

const HISTORY_LIMIT = 50;
const BRANCH_LIMIT = 100;
const SLUG_SUFFIX_BYTES = 3;
const SLUG_MAX_BASE_LENGTH = 40;

const toIso = (date: Date | null): string | null => (date ? date.toISOString() : null);

interface CountRow {
  orgId: string;
  _count: { _all: number };
}

function countsByOrganisation(rows: readonly CountRow[]): Map<string, number> {
  return new Map(rows.map((row) => [row.orgId, row._count._all]));
}

/**
 * One page of tenants, oldest first, optionally filtered by name.
 *
 * @param db - The admin client
 * @param query - Cursor, limit and search text
 * @param now - Decides which plan is in force
 */
export async function listTenants(
  db: AdminTransaction,
  query: TenantListQuery,
  now: Date,
): Promise<{ items: TenantSummary[]; nextCursor: string | null }> {
  const rows = await db.organisation.findMany({
    where: {
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    },
    orderBy: { id: 'asc' },
    take: query.limit + 1,
    select: { id: true, name: true, countryCode: true, createdAt: true },
  });
  const page = rows.slice(0, query.limit);
  const ids = page.map((organisation) => organisation.id);

  const [subscriptions, branchCounts, memberCounts] = await Promise.all([
    db.subscription.findMany({
      where: { orgId: { in: ids } },
      select: {
        orgId: true,
        planCode: true,
        pendingPlanCode: true,
        nextBillingDate: true,
        status: true,
      },
    }),
    db.branch.groupBy({ by: ['orgId'], where: { orgId: { in: ids } }, _count: { _all: true } }),
    db.membership.groupBy({
      by: ['orgId'],
      where: { orgId: { in: ids }, status: 'active' },
      _count: { _all: true },
    }),
  ]);
  const subscriptionByOrg = new Map(subscriptions.map((row) => [row.orgId, row]));
  const branchesByOrg = countsByOrganisation(branchCounts);
  const membersByOrg = countsByOrganisation(memberCounts);

  const items = page.map((organisation) => {
    const subscription = subscriptionByOrg.get(organisation.id);
    return {
      id: organisation.id,
      name: organisation.name,
      countryCode: organisation.countryCode,
      planCode: subscription ? planInForce(subscription, now) : null,
      subscriptionStatus: subscription?.status ?? null,
      branchCount: branchesByOrg.get(organisation.id) ?? 0,
      activeMemberCount: membersByOrg.get(organisation.id) ?? 0,
      createdAt: organisation.createdAt.toISOString(),
    };
  });
  return { items, nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null };
}

async function findOwnerContact(db: AdminTransaction, organisationId: string) {
  const ownership = await db.membership.findFirst({
    where: { orgId: organisationId, role: 'owner' },
    orderBy: { createdAt: 'asc' },
    select: { userId: true, displayName: true, status: true },
  });
  if (!ownership) return null;
  // The name is the one this organisation knows the owner by, kept on the membership.
  const user = await db.user.findUnique({
    where: { id: ownership.userId },
    select: { email: true },
  });
  return user ? { name: ownership.displayName, email: user.email, status: ownership.status } : null;
}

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

function toAdminAuditEvent(row: {
  id: string;
  staffId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  occurredAt: Date;
}): AdminAuditEvent {
  return { ...row, occurredAt: row.occurredAt.toISOString() };
}

const FLAG_FIELDS = {
  id: true,
  key: true,
  scope: true,
  targetOrganisationId: true,
  enabled: true,
  updatedAt: true,
} as const;

export const ADMIN_AUDIT_FIELDS = {
  id: true,
  staffId: true,
  action: true,
  targetType: true,
  targetId: true,
  reason: true,
  occurredAt: true,
} as const;

/**
 * Everything the portal shows about one tenant.
 *
 * @throws AppError not_found for an unknown organisation
 */
export async function describeTenant(
  db: AdminTransaction,
  organisationId: string,
): Promise<TenantDetail> {
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true, name: true, countryCode: true, status: true, createdAt: true },
  });
  if (!organisation) throw notFound('Organisation', { organisationId });

  const [owner, branches, activeMemberCount, subscription, planChanges, flags, adminActions] =
    await Promise.all([
      findOwnerContact(db, organisationId),
      db.branch.findMany({
        where: { orgId: organisationId },
        orderBy: { id: 'asc' },
        take: BRANCH_LIMIT,
        select: { id: true, name: true },
      }),
      db.membership.count({ where: { orgId: organisationId, status: 'active' } }),
      db.subscription.findFirst({
        where: { orgId: organisationId },
        select: {
          planCode: true,
          status: true,
          billingRail: true,
          effectiveFrom: true,
          nextBillingDate: true,
          pendingPlanCode: true,
          customPriceMinorUnits: true,
          customPriceEndsAt: true,
          trialEndsAt: true,
          pilotEndsAt: true,
        },
      }),
      db.planChange.findMany({
        where: { orgId: organisationId },
        orderBy: { at: 'desc' },
        take: HISTORY_LIMIT,
        select: {
          id: true,
          kind: true,
          fromPlanCode: true,
          toPlanCode: true,
          effect: true,
          effectiveFrom: true,
          customPriceMinorUnits: true,
          customPriceEndsAt: true,
          pilotEndsAt: true,
          reason: true,
          changedByStaffId: true,
          at: true,
        },
      }),
      db.featureFlag.findMany({
        where: { targetOrganisationId: organisationId },
        orderBy: { key: 'asc' },
        select: FLAG_FIELDS,
      }),
      db.platformAuditEvent.findMany({
        where: { targetType: 'organisation', targetId: organisationId },
        orderBy: { id: 'desc' },
        take: HISTORY_LIMIT,
        select: ADMIN_AUDIT_FIELDS,
      }),
    ]);

  // Every plan named on the page, in one query.
  const planNames = await planNamesByCode(db, [
    subscription?.planCode ?? null,
    subscription?.pendingPlanCode ?? null,
    ...planChanges.flatMap((change) => [change.fromPlanCode, change.toPlanCode]),
  ]);
  const nameOf = (code: string | null) => (code === null ? null : (planNames.get(code) ?? null));

  return {
    organisation: { ...organisation, createdAt: organisation.createdAt.toISOString() },
    owner,
    branches,
    activeMemberCount,
    subscription: subscription
      ? {
          ...subscription,
          ...namedSubscriptionPlans(planNames, subscription),
          currency: RAIL_CURRENCY[subscription.billingRail],
          effectiveFrom: subscription.effectiveFrom.toISOString(),
          nextBillingDate: subscription.nextBillingDate.toISOString(),
          customPriceEndsAt: toIso(subscription.customPriceEndsAt),
          trialEndsAt: toIso(subscription.trialEndsAt),
          pilotEndsAt: toIso(subscription.pilotEndsAt),
        }
      : null,
    planChanges: planChanges.map((change) => ({
      ...change,
      fromPlanName: nameOf(change.fromPlanCode),
      toPlanName: nameOf(change.toPlanCode),
      effectiveFrom: change.effectiveFrom.toISOString(),
      customPriceEndsAt: toIso(change.customPriceEndsAt),
      pilotEndsAt: toIso(change.pilotEndsAt),
      at: change.at.toISOString(),
    })),
    flags: flags.map(toFlag),
    adminActions: adminActions.map(toAdminAuditEvent),
  };
}

function slugFor(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, SLUG_MAX_BASE_LENGTH);
  return `${base || 'tenant'}-${randomBytes(SLUG_SUFFIX_BYTES).toString('hex')}`;
}

function endDateFor(
  body: CreateTenantBody,
  now: Date,
): { trialEndsAt: Date | null; pilotEndsAt: Date | null } {
  const required = { trial: 'trialEndsOn', pilot: 'pilotEndsOn' } as const;
  if (body.status === 'active') return { trialEndsAt: null, pilotEndsAt: null };
  const field = required[body.status];
  const value = body[field];
  const message = `A ${body.status} needs an end date in the future`;
  if (!value || dateOnly(value).getTime() <= now.getTime()) {
    throw new AppError('invalid_input', message, { issues: [{ path: `body.${field}`, message }] });
  }
  return body.status === 'trial'
    ? { trialEndsAt: dateOnly(value), pilotEndsAt: null }
    : { trialEndsAt: null, pilotEndsAt: dateOnly(value) };
}

export interface ProvisioningContext {
  /** Writes the first branch and the owner invite inside the new tenant. */
  provisionNewTenant: ProvisionNewTenant;
  staffId: string;
  requestId: string;
  now: Date;
}

/**
 * Creates a tenant: the organisation, its subscription and first plan change
 * (in the admin transaction), then its first branch and owner invite (in the
 * tenant). The tenant side runs before the admin transaction commits, so a
 * failure there undoes the organisation.
 *
 * @returns The organisation and the owner's invite link, shown once
 * @throws AppError not_found for an unknown plan; invalid_input for a plan on
 *   the other rail or a missing end date
 */
export async function createTenant(
  db: AdminTransaction,
  body: CreateTenantBody,
  context: ProvisioningContext,
): Promise<{ organisationId: string; inviteUrl: string }> {
  const plan = await requirePlanForRail(db, body.planCode, body.billingRail);
  const endsAt = endDateFor(body, context.now);
  const organisation = await db.organisation.create({
    data: {
      name: body.organisationName,
      slug: slugFor(body.organisationName),
      countryCode: body.countryCode,
    },
    select: { id: true },
  });
  await db.subscription.create({
    data: {
      orgId: organisation.id,
      planCode: plan.code,
      status: body.status,
      billingRail: body.billingRail,
      effectiveFrom: context.now,
      nextBillingDate: firstBillingDate(context.now, body.status, plan.interval, endsAt),
      ...endsAt,
    },
    select: { id: true },
  });
  await db.planChange.create({
    data: {
      orgId: organisation.id,
      kind: 'initial',
      toPlanCode: plan.code,
      effect: 'now',
      effectiveFrom: context.now,
      pilotEndsAt: endsAt.pilotEndsAt,
      reason: body.reason,
      changedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  const { inviteUrl } = await context.provisionNewTenant(
    organisation.id,
    { branchName: body.branchName, ownerName: body.ownerName, ownerEmail: body.ownerEmail },
    { requestId: context.requestId, now: context.now },
  );
  return { organisationId: organisation.id, inviteUrl };
}

/**
 * The two moves an organisation's status can make. Who may make them is the
 * admin permission `tenant.suspend`; this table says from where to where.
 */
const STATUS_MOVES = {
  suspend: { from: 'active', to: 'suspended' },
  restore: { from: 'suspended', to: 'active' },
} as const satisfies Record<string, { from: OrganisationStatus; to: OrganisationStatus }>;

const STATUS_CONFLICT: Record<keyof typeof STATUS_MOVES, string> = {
  suspend: 'The organisation is already suspended',
  restore: 'The organisation is not suspended',
};

async function moveOrganisationStatus(
  db: AdminTransaction,
  organisationId: string,
  move: keyof typeof STATUS_MOVES,
): Promise<OrganisationStatusChangeResult> {
  const { from, to } = STATUS_MOVES[move];
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true, status: true },
  });
  if (!organisation) throw notFound('Organisation', { organisationId });
  if (organisation.status !== from) {
    throw new AppError('conflict', STATUS_CONFLICT[move], { logContext: { organisationId } });
  }
  // Two admins at once: the admin transaction loses a write conflict and nothing is written.
  await db.organisation.update({
    where: { id: organisationId },
    data: { status: to },
    select: { id: true },
  });
  return { organisationId, status: to };
}

/**
 * Suspends an organisation (docs/12-platform-admin.md, "Suspension"). Nothing
 * is deleted: its staff can still sign in, read and export, and the route
 * pipeline refuses their other changes from the next request.
 *
 * @param db - The admin client, inside the change's transaction
 * @param organisationId - The organisation to suspend
 * @returns The organisation and its new status
 * @throws AppError not_found for an unknown organisation; conflict when it is already suspended
 */
export function suspendTenant(
  db: AdminTransaction,
  organisationId: string,
): Promise<OrganisationStatusChangeResult> {
  return moveOrganisationStatus(db, organisationId, 'suspend');
}

/**
 * Restores a suspended organisation. Its jobs, held while it was suspended, run again.
 *
 * @param db - The admin client, inside the change's transaction
 * @param organisationId - The organisation to restore
 * @returns The organisation and its new status
 * @throws AppError not_found for an unknown organisation; conflict when it is not suspended
 */
export function restoreTenant(
  db: AdminTransaction,
  organisationId: string,
): Promise<OrganisationStatusChangeResult> {
  return moveOrganisationStatus(db, organisationId, 'restore');
}
