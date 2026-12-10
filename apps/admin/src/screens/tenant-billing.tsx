import { Button, DescriptionList, ListSkeleton, Section, Skeleton } from '@aos/ui';
import type { AdminTenantBilling } from '@aos/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FilePlus2 } from 'lucide-react';
import { InvoiceList } from '@/components/invoice-list';
import { LoadMore } from '@/components/load-more';
import { PlanLabel } from '@/components/plan-label';
import { ErrorState, NoRecordsState } from '@/components/states';
import { TenantPage } from '@/components/tenant-page';
import { invoicesQuery, tenantBillingQuery } from '@/lib/billing-api';
import { formatDate, formatMoney, label } from '@/lib/format';

function SubscriptionSection({ billing }: { billing: AdminTenantBilling }) {
  const { subscription } = billing;
  if (!subscription) {
    return (
      <Section title="Subscription">
        <NoRecordsState
          title="No subscription"
          description="This tenant has no plan, so there is nothing to bill."
        />
      </Section>
    );
  }
  return (
    <Section title="Subscription">
      <DescriptionList
        items={[
          {
            label: 'Plan',
            value: <PlanLabel name={subscription.planName} code={subscription.planCode} />,
          },
          { label: 'Status', value: label(subscription.status) },
          { label: 'Next billing date', value: formatDate(subscription.nextBillingDate) },
          ...(subscription.customPriceMinorUnits !== null && subscription.customPriceEndsAt
            ? [
                {
                  label: 'Custom price',
                  value: `${formatMoney(subscription.customPriceMinorUnits, subscription.currency)} until ${formatDate(subscription.customPriceEndsAt)}`,
                },
              ]
            : []),
        ]}
      />
    </Section>
  );
}

function TenantInvoices({
  organisationId,
  canDraft,
}: {
  organisationId: string;
  canDraft: boolean;
}) {
  const invoices = useInfiniteQuery(invoicesQuery({ organisationId }));
  const items = invoices.data?.pages.flatMap((page) => page.items) ?? [];
  const newInvoice = canDraft ? (
    <Button size="sm" asChild>
      <Link to="/tenants/$organisationId/invoices/new" params={{ organisationId }}>
        <FilePlus2 aria-hidden="true" />
        New invoice
      </Link>
    </Button>
  ) : null;

  return (
    <section aria-label="Invoices" className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-medium">Invoices</h2>
        {items.length ? newInvoice : null}
      </div>
      {invoices.isPending ? (
        <ListSkeleton rows={3} label="Loading invoices" />
      ) : invoices.isError ? (
        <ErrorState error={invoices.error} onRetry={() => void invoices.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No invoices yet"
          description="Drafts and issued VAT invoices for this tenant appear here."
          action={newInvoice}
        />
      ) : (
        <InvoiceList invoices={items} showOrganisation={false} />
      )}
      <LoadMore
        hasMore={invoices.hasNextPage}
        loading={invoices.isFetchingNextPage}
        onLoad={() => void invoices.fetchNextPage()}
      />
    </section>
  );
}

function BillingBody({
  organisationId,
  canManage,
}: {
  organisationId: string;
  canManage: boolean;
}) {
  const billing = useQuery(tenantBillingQuery(organisationId));
  if (billing.isPending) {
    return (
      <div role="status" aria-label="Loading billing" className="grid gap-8">
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-32 w-full rounded-lg" />
      </div>
    );
  }
  if (billing.isError) {
    return <ErrorState error={billing.error} onRetry={() => void billing.refetch()} />;
  }
  const hasSubscription = billing.data.subscription !== null;
  return (
    <>
      <div className="mb-8 grid gap-8 lg:grid-cols-2">
        <SubscriptionSection billing={billing.data} />
      </div>
      <TenantInvoices organisationId={organisationId} canDraft={canManage && hasSubscription} />
    </>
  );
}

/** One tenant's billing: subscription and our invoices to them. */
export function TenantBillingScreen({
  organisationId,
  canManage,
}: {
  organisationId: string;
  canManage: boolean;
}) {
  return (
    <TenantPage organisationId={organisationId} tab="billing" loadingLabel="Loading billing">
      {() => <BillingBody organisationId={organisationId} canManage={canManage} />}
    </TenantPage>
  );
}
