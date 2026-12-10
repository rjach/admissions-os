import type { ChangePlanBody, ExtendPilotBody, Plan, SetCustomPriceBody } from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError, notFound } from '../../platform/errors';
import { dateOnly } from './billing-dates';

/**
 * Plan and price changes from the admin portal (docs/12-platform-admin.md,
 * "Manual plan changes"). Each one changes the subscription and writes a plan
 * change row. The admin pipeline adds the admin audit event and the copy in
 * the tenant's own audit log.
 */

/** NPR invoices for Nepal; Dodo bills in US dollars everywhere else (marketing/02-pricing.md). */
export const RAIL_CURRENCY = { npr: 'NPR', dodo: 'USD' } as const;

export type BillingRail = keyof typeof RAIL_CURRENCY;

export interface PlanChangeOutcome {
  organisationId: string;
  planChangeId: string;
}

interface ChangeContext {
  organisationId: string;
  staffId: string;
  now: Date;
}

const SUBSCRIPTION_FIELDS = {
  id: true,
  planCode: true,
  status: true,
  billingRail: true,
  nextBillingDate: true,
  pilotEndsAt: true,
} as const;

/**
 * Each plan's display name by code, read in one query. A code whose plan
 * record is missing has no entry.
 *
 * @param db - The admin client
 * @param codes - Plan codes; nulls are skipped
 * @returns Names by code
 */
export async function planNamesByCode(
  db: Pick<AdminTransaction, 'plan'>,
  codes: readonly (string | null)[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = [...new Set(codes.filter((code): code is string => code !== null))];
  if (wanted.length === 0) return new Map();
  const plans = await db.plan.findMany({
    where: { code: { in: wanted } },
    select: { code: true, name: true },
  });
  return new Map(plans.map((plan) => [plan.code, plan.name]));
}

/**
 * Each plan's display name for a subscription's plan codes, so the admin
 * portal shows "Office" beside `np-office-monthly` as the organisation's
 * billing page does. A name is null when the plan record is missing.
 *
 * @param db - The admin client
 * @param subscription - The current and pending plan codes
 * @returns The two names
 */
export async function planNamesOf(
  db: Pick<AdminTransaction, 'plan'>,
  subscription: { planCode: string; pendingPlanCode: string | null },
): Promise<{ planName: string | null; pendingPlanName: string | null }> {
  const names = await planNamesByCode(db, [subscription.planCode, subscription.pendingPlanCode]);
  return namedSubscriptionPlans(names, subscription);
}

/** The subscription's plan names from names already read. */
export function namedSubscriptionPlans(
  names: ReadonlyMap<string, string>,
  subscription: { planCode: string; pendingPlanCode: string | null },
): { planName: string | null; pendingPlanName: string | null } {
  return {
    planName: names.get(subscription.planCode) ?? null,
    pendingPlanName: subscription.pendingPlanCode
      ? (names.get(subscription.pendingPlanCode) ?? null)
      : null,
  };
}

/** @returns every plan, active first, then by code */
export async function listPlans(db: AdminTransaction): Promise<{ items: Plan[] }> {
  const items = await db.plan.findMany({
    orderBy: [{ active: 'desc' }, { code: 'asc' }],
    select: {
      code: true,
      name: true,
      priceMinorUnits: true,
      currency: true,
      interval: true,
      includedSeats: true,
      includedFilesPerMonth: true,
      sourceNote: true,
      active: true,
    },
  });
  return { items };
}

/**
 * A plan that can be chosen for a subscription on this billing rail.
 *
 * @throws AppError not_found for an unknown or retired plan; invalid_input for a plan in another currency
 */
export async function requirePlanForRail(
  db: AdminTransaction,
  planCode: string,
  rail: BillingRail,
): Promise<{ code: string; interval: 'month' | 'year' }> {
  const plan = await db.plan.findUnique({
    where: { code: planCode },
    select: { code: true, currency: true, interval: true, active: true },
  });
  if (!plan?.active) throw notFound('Plan', { planCode });
  if (plan.currency !== RAIL_CURRENCY[rail]) {
    const message = 'This plan is priced for the other billing rail';
    throw new AppError('invalid_input', message, {
      issues: [{ path: 'body.planCode', message }],
    });
  }
  return { code: plan.code, interval: plan.interval };
}

async function requireSubscription(db: AdminTransaction, organisationId: string) {
  const subscription = await db.subscription.findFirst({
    where: { orgId: organisationId },
    select: SUBSCRIPTION_FIELDS,
  });
  if (!subscription) throw notFound('Subscription', { organisationId });
  return subscription;
}

function invalidDate(path: string, message: string): AppError {
  return new AppError('invalid_input', message, { issues: [{ path, message }] });
}

/**
 * Moves an organisation to another plan, now or from the next billing date.
 * Upgrades now are charged pro rata on the next invoice; that is billing's
 * job, not this function's.
 *
 * @throws AppError not_found for the subscription or plan; conflict when the plan is already in force
 */
export async function changePlan(
  db: AdminTransaction,
  body: ChangePlanBody,
  context: ChangeContext,
): Promise<PlanChangeOutcome> {
  const subscription = await requireSubscription(db, context.organisationId);
  const plan = await requirePlanForRail(db, body.planCode, subscription.billingRail);
  if (plan.code === subscription.planCode) {
    throw new AppError('conflict', 'The organisation is already on this plan');
  }
  const startsNow = body.effect === 'now';
  const effectiveFrom = startsNow ? context.now : subscription.nextBillingDate;
  await db.subscription.update({
    where: { id: subscription.id },
    data: startsNow
      ? { planCode: plan.code, effectiveFrom, pendingPlanCode: null }
      : { pendingPlanCode: plan.code },
    select: { id: true },
  });
  const change = await db.planChange.create({
    data: {
      orgId: context.organisationId,
      kind: 'plan',
      fromPlanCode: subscription.planCode,
      toPlanCode: plan.code,
      effect: body.effect,
      effectiveFrom,
      reason: body.reason,
      changedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  return { organisationId: context.organisationId, planChangeId: change.id };
}

/**
 * Sets a price that overrides the plan's until an end date. A custom price
 * always has a reason and an end date.
 *
 * @throws AppError invalid_input when the end date is not in the future
 */
export async function setCustomPrice(
  db: AdminTransaction,
  body: SetCustomPriceBody,
  context: ChangeContext,
): Promise<PlanChangeOutcome> {
  const endsAt = dateOnly(body.endsOn);
  if (endsAt.getTime() <= context.now.getTime()) {
    throw invalidDate('body.endsOn', 'The end date must be in the future');
  }
  const subscription = await requireSubscription(db, context.organisationId);
  await db.subscription.update({
    where: { id: subscription.id },
    data: {
      customPriceMinorUnits: body.priceMinorUnits,
      customPriceReason: body.reason,
      customPriceEndsAt: endsAt,
    },
    select: { id: true },
  });
  const change = await db.planChange.create({
    data: {
      orgId: context.organisationId,
      kind: 'custom_price',
      fromPlanCode: subscription.planCode,
      toPlanCode: subscription.planCode,
      effect: 'now',
      effectiveFrom: context.now,
      customPriceMinorUnits: body.priceMinorUnits,
      customPriceEndsAt: endsAt,
      reason: body.reason,
      changedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  return { organisationId: context.organisationId, planChangeId: change.id };
}

/**
 * Moves the end of a pilot later. The first invoice moves with it.
 *
 * @throws AppError conflict when the organisation is not on a pilot;
 *   invalid_input when the new date is not later than the current end
 */
export async function extendPilot(
  db: AdminTransaction,
  body: ExtendPilotBody,
  context: ChangeContext,
): Promise<PlanChangeOutcome> {
  const subscription = await requireSubscription(db, context.organisationId);
  if (subscription.status !== 'pilot') {
    throw new AppError('conflict', 'The organisation is not on a pilot');
  }
  const pilotEndsAt = dateOnly(body.pilotEndsOn);
  const currentEnd = subscription.pilotEndsAt ?? context.now;
  if (pilotEndsAt.getTime() <= Math.max(currentEnd.getTime(), context.now.getTime())) {
    throw invalidDate('body.pilotEndsOn', 'The new end date must be later than the current one');
  }
  await db.subscription.update({
    where: { id: subscription.id },
    data: { pilotEndsAt, nextBillingDate: pilotEndsAt },
    select: { id: true },
  });
  const change = await db.planChange.create({
    data: {
      orgId: context.organisationId,
      kind: 'pilot_extension',
      fromPlanCode: subscription.planCode,
      toPlanCode: subscription.planCode,
      effect: 'now',
      effectiveFrom: context.now,
      pilotEndsAt,
      reason: body.reason,
      changedByStaffId: context.staffId,
    },
    select: { id: true },
  });
  return { organisationId: context.organisationId, planChangeId: change.id };
}
