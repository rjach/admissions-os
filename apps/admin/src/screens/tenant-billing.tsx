import { Button, DescriptionList, ListSkeleton, Section, Skeleton } from '@aos/ui';
import type { AdminTenantBilling, DodoMirror } from '@aos/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FilePlus2, TriangleAlert } from 'lucide-react';
import { InvoiceList } from '@/components/invoice-list';
import { LoadMore } from '@/components/load-more';
import { PlanLabel } from '@/components/plan-label';
import { ErrorState, NoRecordsState } from '@/components/states';
import { TenantPage } from '@/components/tenant-page';
import { invoicesQuery, tenantBillingQuery } from '@/lib/billing-api';
import { DODO_MISMATCH_LABELS, DODO_STATUS_LABELS } from '@/lib/billing-labels';
import { formatDate, formatMoney, label } from '@/lib/format';

const NOT_YET = 'Not yet';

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
          { label: 'Billing', value: label(subscription.billingRail) },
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

function MismatchWarning({ billing }: { billing: AdminTenantBilling }) {
  if (!billing.dodoMismatch) return null;
  return (
    <div
      role="alert"
      className="border-warning/40 bg-warning/8 mb-8 flex gap-3 rounded-lg border p-4 text-[13px]"
    >
      <TriangleAlert aria-hidden="true" className="text-warning mt-0.5 size-4 shrink-0" />
      <div className="grid gap-1">
        <p className="font-medium">What Dodo bills differs from our subscription</p>
        <ul className="text-muted-foreground grid gap-0.5">
          {billing.dodoMismatchReasons.map((reason) => (
            <li key={reason}>{DODO_MISMATCH_LABELS[reason]}</li>
          ))}
        </ul>
        <p className="text-muted-foreground">
          Entitlements come from our subscription. Change the subscription in Dodo so the two match.
        </p>
      </div>
    </div>
  );
}

function DodoSection({ dodo }: { dodo: DodoMirror }) {
  const money =
    dodo.amountMinor !== null && dodo.currency
      ? formatMoney(dodo.amountMinor, dodo.currency)
      : NOT_YET;
  return (
    <Section title="What Dodo last told us" description="Updated from Dodo’s signed events.">
      <DescriptionList
        items={[
          { label: 'Dodo status', value: dodo.status ? DODO_STATUS_LABELS[dodo.status] : NOT_YET },
          {
            label: 'Product',
            value: <span className="font-mono text-xs">{dodo.productId ?? NOT_YET}</span>,
          },
          {
            label: 'Branches billed',
            value: dodo.quantity === null ? NOT_YET : String(dodo.quantity),
          },
          { label: 'Recurring amount', value: money },
          {
            label: 'Next billing date',
            value: dodo.nextBillingDate ? formatDate(dodo.nextBillingDate) : NOT_YET,
          },
          { label: 'Last payment', value: dodo.lastPaymentStatus ?? NOT_YET },
          { label: 'Last event', value: dodo.lastEventAt ? formatDate(dodo.lastEventAt) : NOT_YET },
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
  const onNpr = billing.data.subscription?.billingRail === 'npr';
  return (
    <>
      <MismatchWarning billing={billing.data} />
      <div className="mb-8 grid gap-8 lg:grid-cols-2">
        <SubscriptionSection billing={billing.data} />
        {billing.data.dodo ? <DodoSection dodo={billing.data.dodo} /> : null}
      </div>
      {billing.data.subscription && !onNpr ? (
        <p className="text-muted-foreground mb-3 text-[13px]">
          This tenant pays by card through Dodo. NPR invoices are only drafted for tenants who pay
          by bank transfer.
        </p>
      ) : null}
      <TenantInvoices organisationId={organisationId} canDraft={canManage && onNpr} />
    </>
  );
}

/** One tenant's billing: subscription, the Dodo mirror and its warning, and our invoices to them. */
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
