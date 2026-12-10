import {
  PLATFORM_CURRENCY,
  platformBranchPriceMinor,
  pricePlatformLines,
  type BillingOverview,
} from '@aos/shared';
import { DescriptionList, Section } from '@aos/ui';
import { NoRecordsState } from '@/components/states';
import {
  BILLING_RAIL_LABELS,
  DODO_STATUS_LABELS,
  PLAN_INTERVAL_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from '@/lib/billing-labels';
import { formatBasisPoints } from '@/lib/fees-labels';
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

const TOTAL_LABELS: Record<Plan['interval'], string> = {
  month: 'Your monthly total',
  year: 'Your yearly total',
};

/** Not printed anywhere: the shared pricing needs a line description. */
const ESTIMATE_LINE = 'Plan, per open branch';

const branchesText = (count: number): string =>
  count === 1 ? '1 branch' : `${String(count)} branches`;

/**
 * What the next bill comes to, priced by the same functions as our invoice:
 * the per-branch price in force today times open branches, with VAT on the
 * line rounded half up in paisa. On the card rail Dodo adds its own tax.
 * Nothing is shown for an NPR-rail plan not priced in NPR, which our
 * invoice would refuse.
 */
function totalFacts(plan: Plan, overview: BillingOverview, now: Date) {
  const subscription = overview.subscription;
  if (!subscription) return [];
  const branches = overview.usage.openBranches;
  const unitAmountMinor = platformBranchPriceMinor(
    plan.priceMinorUnits,
    {
      customPriceMinorUnits: subscription.customPriceMinorUnits,
      customPriceEndsAt: subscription.customPriceEndsAt
        ? new Date(subscription.customPriceEndsAt)
        : null,
    },
    now,
  );
  const money = (minor: number) => formatMoney(minor, plan.currency);
  const times = `${money(unitAmountMinor)} × ${branchesText(branches)}`;
  const label = TOTAL_LABELS[plan.interval];
  const line = [{ description: ESTIMATE_LINE, quantity: branches, unitAmountMinor }];
  if (subscription.billingRail === 'dodo') {
    const { subtotalMinor } = pricePlatformLines(line, 0);
    return [{ label, value: `${times} = ${money(subtotalMinor)}, tax added by Dodo` }];
  }
  const vat = overview.vat;
  if (!vat || plan.currency !== PLATFORM_CURRENCY) return [];
  if (vat.rateBasisPoints === null) {
    const { subtotalMinor } = pricePlatformLines(line, 0);
    return [
      { label, value: `${times} = ${money(subtotalMinor)}, plus VAT, shown on your invoice` },
    ];
  }
  const { totalMinor } = pricePlatformLines(line, vat.rateBasisPoints);
  return [
    { label, value: `${times} + VAT = ${money(totalMinor)}` },
    {
      label: 'VAT',
      value: `${formatBasisPoints(vat.rateBasisPoints)}, from the Nepal country pack version ${vat.packVersion}`,
    },
  ];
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
        <DescriptionList
          items={[
            ...planFacts(overview.plan, overview.subscription),
            ...totalFacts(overview.plan, overview, new Date()),
          ]}
        />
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
          value: dodo.nextBillingDate ? formatDate(dodo.nextBillingDate) : 'No payment scheduled',
        },
        { label: 'Last payment', value: dodo.lastPaymentStatus ?? 'None yet' },
      ]}
    />
  );
}
