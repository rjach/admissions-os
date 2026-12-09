import { type BillingOverview } from '@aos/shared';
import { DescriptionList, Section } from '@aos/ui';
import { NoRecordsState } from '@/components/states';
import {
  BILLING_RAIL_LABELS,
  DODO_STATUS_LABELS,
  PLAN_INTERVAL_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from '@/lib/billing-labels';
import { formatDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';

type Plan = NonNullable<BillingOverview['plan']>;
type Subscription = NonNullable<BillingOverview['subscription']>;

function statusText(subscription: Subscription): string {
  const label = SUBSCRIPTION_STATUS_LABELS[subscription.status];
  if (subscription.status === 'trial' && subscription.trialEndsAt) {
    return `${label}, ends ${formatDate(subscription.trialEndsAt)}`;
  }
  if (subscription.status === 'pilot' && subscription.pilotEndsAt) {
    return `${label}, ends ${formatDate(subscription.pilotEndsAt)}`;
  }
  return label;
}

function planFacts(plan: Plan, subscription: Subscription | null) {
  const facts = [
    { label: 'Plan', value: plan.name },
    {
      label: 'Price',
      value: `${formatMoney(plan.priceMinorUnits, plan.currency)} ${PLAN_INTERVAL_LABELS[plan.interval]}`,
    },
  ];
  if (plan.includedFilesPerMonth !== null) {
    facts.push({ label: 'Files included', value: `${String(plan.includedFilesPerMonth)} a month` });
  }
  if (!subscription) return facts;
  if (subscription.customPriceMinorUnits !== null) {
    const price = formatMoney(subscription.customPriceMinorUnits, subscription.currency);
    facts.push({
      label: 'Your price',
      value: subscription.customPriceEndsAt
        ? `${price} per branch until ${formatDate(subscription.customPriceEndsAt)}`
        : `${price} per branch`,
    });
  }
  facts.push(
    { label: 'Status', value: statusText(subscription) },
    { label: 'Next billing date', value: formatDate(subscription.nextBillingDate) },
    { label: 'Paying by', value: BILLING_RAIL_LABELS[subscription.billingRail] },
  );
  if (subscription.pendingPlanCode) {
    const pendingPlan = subscription.pendingPlanName ?? subscription.pendingPlanCode;
    facts.push({
      label: 'Coming change',
      value: `Moves to the ${pendingPlan} plan on ${formatDate(subscription.nextBillingDate)}`,
    });
  }
  return facts;
}

function usageFacts(overview: BillingOverview) {
  const { activeMembers, openBranches } = overview.usage;
  const seats = overview.plan?.includedSeats ?? null;
  return [
    {
      label: 'Active members',
      value:
        seats === null
          ? `${String(activeMembers)}, no seat limit on this plan`
          : `${String(activeMembers)} of ${String(seats)} seats`,
    },
    { label: 'Open branches', value: `${String(openBranches)}, billed per open branch` },
  ];
}

/**
 * The plan in force, the subscription and usage against the plan. Without a
 * subscription there is nothing to bill yet, and the page says so.
 */
export function PlanSummary({ overview }: { overview: BillingOverview }) {
  if (!overview.plan) {
    return (
      <NoRecordsState
        title="No plan set up yet"
        description="Admissions OS support sets up your plan. Your plan, usage and invoices appear here once it is in place."
      />
    );
  }
  return (
    <div className="grid gap-8">
      <Section
        title="Plan"
        description="Plan changes are made by Admissions OS support and listed below."
      >
        <DescriptionList items={planFacts(overview.plan, overview.subscription)} />
      </Section>
      <Section title="Usage" description="What your organisation uses today, against the plan.">
        <DescriptionList items={usageFacts(overview)} />
      </Section>
    </div>
  );
}

/** What Dodo Payments last told Admissions OS about the card subscription. */
export function DodoFacts({ dodo }: { dodo: NonNullable<BillingOverview['dodo']> }) {
  return (
    <DescriptionList
      items={[
        {
          label: 'Card subscription',
          value: dodo.status ? DODO_STATUS_LABELS[dodo.status] : 'Not started',
        },
        {
          label: 'Next card payment',
          value: dodo.nextBillingDate ? formatDate(dodo.nextBillingDate) : 'Not set',
        },
        { label: 'Last payment', value: dodo.lastPaymentStatus ?? 'None yet' },
      ]}
    />
  );
}
