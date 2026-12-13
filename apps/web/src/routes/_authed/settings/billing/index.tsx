import { can } from '@aos/shared';
import { Crumb, Page, PageHeader } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { BillingPageSkeleton } from '@/components/billing/billing-skeleton';
import { BillingInvoiceList, PlanChangeList } from '@/components/billing/billing-lists';
import { HowToPay } from '@/components/billing/how-to-pay';
import { PlanSummary } from '@/components/billing/plan-summary';
import { PageError, PageNoAccess } from '@/components/page-states';
import {
  billingInvoicesQueryOptions,
  billingOverviewQueryOptions,
  billingPlanChangesQueryOptions,
} from '@/lib/billing-api';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Billing</Crumb>
  </>
);

/**
 * `/settings/billing`: the organisation's Admissions OS plan, usage against
 * it, how to pay and change plan, plan changes and our invoices, for the
 * owner and finance. Reads only, so it stays open while suspended.
 */
export const Route = createFileRoute('/_authed/settings/billing/')({
  head: () => pageHead('Billing', 'Settings'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'billing.read')) return;
    await Promise.all([
      context.queryClient.query(billingOverviewQueryOptions),
      context.queryClient.infiniteQuery(billingInvoicesQueryOptions),
      context.queryClient.infiniteQuery(billingPlanChangesQueryOptions),
    ]);
  },
  pendingComponent: () => <BillingPageSkeleton crumbs={crumbs} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: BillingScreen,
});

function BillingScreen() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  if (!can(session.role, 'billing.read')) return <PageNoAccess crumbs={crumbs} />;
  return <BillingBody />;
}

function BillingBody() {
  const { data: overview } = useSuspenseQuery(billingOverviewQueryOptions);
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Billing"
        description="Your Admissions OS plan, what you use against it, and our invoices to you."
      />
      <div className="grid gap-10">
        <PlanSummary overview={overview} />
        <HowToPay />
        <BillingInvoiceList />
        {overview.plan ? (
          <PlanChangeList currency={overview.subscription?.currency ?? overview.plan.currency} />
        ) : null}
      </div>
    </Page>
  );
}
