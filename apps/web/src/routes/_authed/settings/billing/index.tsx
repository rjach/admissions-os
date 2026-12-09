import { can } from '@aos/shared';
import { Crumb, Page, PageHeader, Section } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { BillingPageSkeleton } from '@/components/billing/billing-skeleton';
import { BillingInvoiceList, PlanChangeList } from '@/components/billing/billing-lists';
import { CardPayment, CardPaymentUnavailable } from '@/components/billing/card-payment';
import { DodoFacts, PlanSummary } from '@/components/billing/plan-summary';
import { PageError, PageNoAccess } from '@/components/page-states';
import {
  billingInvoicesQueryOptions,
  billingOverviewQueryOptions,
  billingPlanChangesQueryOptions,
} from '@/lib/billing-api';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Billing</Crumb>
  </>
);

/**
 * `/settings/billing`: the organisation's Admissions OS plan, usage against
 * it, plan changes and our invoices, for the owner and finance. On the card
 * rail the owner can open a payment page. Open while suspended: paying is how
 * an organisation comes back.
 */
export const Route = createFileRoute('/_authed/settings/billing/')({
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
  // A support session may read billing but never a live payment page (the API refuses it too).
  const canPay = can(session.role, 'billing.checkout') && !session.support;
  return <BillingBody canPay={canPay} />;
}

function BillingBody({ canPay }: { canPay: boolean }) {
  const { data: overview } = useSuspenseQuery(billingOverviewQueryOptions);
  const onCard = overview.billingRail === 'dodo';
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Billing"
        description="Your Admissions OS plan, what you use against it, and our invoices to you."
      />
      <div className="grid gap-10">
        <PlanSummary overview={overview} />
        {onCard ? (
          <Section
            title="Card payments"
            description="Your plan is paid by card through Dodo Payments."
          >
            {overview.dodo ? <DodoFacts dodo={overview.dodo} /> : null}
            {/* The overview says whether Dodo is switched on, so the page never asks a checkout that would be refused. */}
            {!overview.cardPaymentAvailable ? (
              <div className={overview.dodo ? 'border-t' : undefined}>
                <CardPaymentUnavailable />
              </div>
            ) : canPay ? (
              <div className={overview.dodo ? 'border-t' : undefined}>
                <CardPayment />
              </div>
            ) : null}
            {!overview.dodo && overview.cardPaymentAvailable && !canPay ? (
              <p className="text-muted-foreground p-4 text-[13px]">
                No card payment has been made yet. The owner pays from this page.
              </p>
            ) : null}
          </Section>
        ) : null}
        <BillingInvoiceList />
        {overview.plan ? (
          <PlanChangeList currency={overview.subscription?.currency ?? overview.plan.currency} />
        ) : null}
      </div>
    </Page>
  );
}
