import { type BillingInvoiceSummary, type BillingPlanChange } from '@aos/shared';
import { Badge, formatIsoDate, ListSkeleton, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { billingInvoicesQueryOptions, billingPlanChangesQueryOptions } from '@/lib/billing-api';
import {
  CHANGED_BY_SUPPORT,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONES,
  PLAN_CHANGE_EFFECT_LABELS,
  PLAN_CHANGE_KIND_LABELS,
} from '@/lib/billing-labels';
import { formatDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';

function InvoiceRow({ invoice }: { invoice: BillingInvoiceSummary }) {
  const number = invoice.number ?? 'Invoice';
  return (
    <RecordRow className="flex-wrap">
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <Link
          to="/settings/billing/invoices/$invoiceId"
          params={{ invoiceId: invoice.id }}
          className="text-primary-ink tabular text-sm font-medium hover:underline"
        >
          {number}
        </Link>
        <span className="text-muted-foreground tabular text-xs">
          {`${formatIsoDate(invoice.periodStart)} to ${formatIsoDate(invoice.periodEnd)}`}
        </span>
      </div>
      <div className="grid justify-items-end gap-0.5">
        <span className="tabular text-sm">{formatMoney(invoice.totalMinor, invoice.currency)}</span>
        {invoice.outstandingMinor > 0 ? (
          <span className="text-muted-foreground tabular text-xs">
            {`Outstanding ${formatMoney(invoice.outstandingMinor, invoice.currency)}`}
          </span>
        ) : null}
      </div>
      <Badge tone={PAYMENT_STATUS_TONES[invoice.paymentStatus]} dot>
        {PAYMENT_STATUS_LABELS[invoice.paymentStatus]}
      </Badge>
    </RecordRow>
  );
}

/** Admissions OS's issued invoices to the organisation, newest first. */
export function BillingInvoiceList() {
  const invoices = useInfiniteQuery(billingInvoicesQueryOptions);
  const items = invoices.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Section
      title="Invoices"
      description="VAT invoices from Admissions OS, with what has been received against each."
      card={false}
    >
      {invoices.isPending ? (
        <ListSkeleton rows={3} label="Loading invoices" />
      ) : invoices.isError ? (
        <ErrorState error={invoices.error} onRetry={() => void invoices.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No invoices yet"
          description="Invoices from Admissions OS appear here once they are issued."
        />
      ) : (
        <>
          <RecordList label="Invoices">
            {items.map((invoice) => (
              <InvoiceRow key={invoice.id} invoice={invoice} />
            ))}
          </RecordList>
          <ShowMore
            hasNextPage={invoices.hasNextPage}
            isFetchingNextPage={invoices.isFetchingNextPage}
            isFetchNextPageError={invoices.isFetchNextPageError}
            fetchNextPage={invoices.fetchNextPage}
            failedText="Could not load more invoices. Try again."
          />
        </>
      )}
    </Section>
  );
}

function planChangeDetail(change: BillingPlanChange, currency: string): string {
  if (change.kind === 'custom_price' && change.customPriceMinorUnits !== null) {
    return change.customPriceEndsAt
      ? `Custom price ${formatMoney(change.customPriceMinorUnits, currency)} per branch until ${formatDate(change.customPriceEndsAt)}`
      : `Custom price ${formatMoney(change.customPriceMinorUnits, currency)} per branch`;
  }
  if (change.kind === 'pilot_extension' && change.pilotEndsAt) {
    return `Pilot now ends ${formatDate(change.pilotEndsAt)}`;
  }
  // The name, or the code when the plan record is missing.
  const toPlan = change.toPlanName ?? change.toPlanCode;
  if (!change.fromPlanCode) return `Plan set to ${toPlan}`;
  return `From ${change.fromPlanName ?? change.fromPlanCode} to ${toPlan}`;
}

function PlanChangeRow({ change, currency }: { change: BillingPlanChange; currency: string }) {
  return (
    <RecordRow className="flex-wrap items-start">
      <div className="grid min-w-0 flex-1 basis-60 gap-0.5">
        <span className="text-sm font-medium">{PLAN_CHANGE_KIND_LABELS[change.kind]}</span>
        <span className="text-[13px] break-words">{planChangeDetail(change, currency)}</span>
        <span className="text-muted-foreground text-xs">
          {`${PLAN_CHANGE_EFFECT_LABELS[change.effect]}: ${formatDate(change.effectiveFrom)}. ${CHANGED_BY_SUPPORT}, ${formatDate(change.at)}.`}
        </span>
      </div>
    </RecordRow>
  );
}

/**
 * Every change to the plan, made by Admissions OS support, newest first.
 *
 * @param currency - The subscription's currency, which custom prices are in
 */
export function PlanChangeList({ currency }: { currency: string }) {
  const changes = useInfiniteQuery(billingPlanChangesQueryOptions);
  const items = changes.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Section
      title="Plan changes"
      description="Every change to your plan. Each is also in your audit log."
      card={false}
    >
      {changes.isPending ? (
        <ListSkeleton rows={2} label="Loading plan changes" />
      ) : changes.isError ? (
        <ErrorState error={changes.error} onRetry={() => void changes.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No plan changes yet"
          description="When Admissions OS support sets up or changes your plan, the change appears here."
        />
      ) : (
        <>
          <RecordList label="Plan changes">
            {items.map((change) => (
              <PlanChangeRow key={change.id} change={change} currency={currency} />
            ))}
          </RecordList>
          <ShowMore
            hasNextPage={changes.hasNextPage}
            isFetchingNextPage={changes.isFetchingNextPage}
            isFetchNextPageError={changes.isFetchNextPageError}
            fetchNextPage={changes.fetchNextPage}
            failedText="Could not load more plan changes. Try again."
          />
        </>
      )}
    </Section>
  );
}
