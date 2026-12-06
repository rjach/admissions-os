/**
 * Date rules for subscriptions. Pure, so every boundary can be tested.
 * All dates are UTC; a date entered in the portal is midnight UTC of that day.
 */

export type BillingInterval = 'month' | 'year';
export type SubscriptionStatus = 'trial' | 'pilot' | 'active';

const MONTHS_IN_YEAR = 12;

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * One billing interval later. A month after 31 January is the last day of
 * February, not 3 March.
 *
 * @param from - The start
 * @param interval - Month or year
 */
export function addBillingInterval(from: Date, interval: BillingInterval): Date {
  const months = interval === 'year' ? MONTHS_IN_YEAR : 1;
  const totalMonths = from.getUTCMonth() + months;
  const year = from.getUTCFullYear() + Math.floor(totalMonths / MONTHS_IN_YEAR);
  const monthIndex = totalMonths % MONTHS_IN_YEAR;
  const day = Math.min(from.getUTCDate(), daysInMonth(year, monthIndex));
  return new Date(
    Date.UTC(
      year,
      monthIndex,
      day,
      from.getUTCHours(),
      from.getUTCMinutes(),
      from.getUTCSeconds(),
      from.getUTCMilliseconds(),
    ),
  );
}

/** `YYYY-MM-DD` as midnight UTC. The input is already validated by DateOnlySchema. */
export function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/**
 * When the first invoice is due: when a trial or pilot ends, or one interval
 * after the start for a paid plan.
 */
export function firstBillingDate(
  start: Date,
  status: SubscriptionStatus,
  interval: BillingInterval,
  endsAt: { trialEndsAt: Date | null; pilotEndsAt: Date | null },
): Date {
  if (status === 'trial' && endsAt.trialEndsAt) return endsAt.trialEndsAt;
  if (status === 'pilot' && endsAt.pilotEndsAt) return endsAt.pilotEndsAt;
  return addBillingInterval(start, interval);
}

/**
 * The plan in force at a moment: a plan chosen for the next billing date
 * takes over once that date has passed. No job is needed to switch it.
 */
export function planInForce(
  subscription: { planCode: string; pendingPlanCode: string | null; nextBillingDate: Date },
  now: Date,
): string {
  const switched =
    subscription.pendingPlanCode !== null &&
    subscription.nextBillingDate.getTime() <= now.getTime();
  return switched && subscription.pendingPlanCode
    ? subscription.pendingPlanCode
    : subscription.planCode;
}
