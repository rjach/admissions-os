import { Button, Crumb, ListSkeleton, Page, PageHeader, SegmentedControl, Select } from '@aos/ui';
import type { PlatformInvoiceStatus, PlatformPaymentStatus } from '@aos/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CalendarRange, X } from 'lucide-react';
import { useState } from 'react';
import { InvoiceList } from '@/components/invoice-list';
import { LoadMore } from '@/components/load-more';
import { ErrorState, NoRecordsState } from '@/components/states';
import { TenantPicker } from '@/components/tenant-picker';
import { invoicesQuery, type InvoiceFilters } from '@/lib/billing-api';
import { INVOICE_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/billing-labels';

type StatusChoice = PlatformInvoiceStatus | 'any';

const STATUS_OPTIONS: { value: StatusChoice; label: string }[] = [
  { value: 'any', label: 'All' },
  { value: 'draft', label: INVOICE_STATUS_LABELS.draft },
  { value: 'issued', label: INVOICE_STATUS_LABELS.issued },
  { value: 'discarded', label: INVOICE_STATUS_LABELS.discarded },
];

type PaymentChoice = PlatformPaymentStatus | 'any';

const PAYMENT_OPTIONS: { value: PaymentChoice; label: string }[] = [
  { value: 'any', label: 'Any payment state' },
  { value: 'unpaid', label: PAYMENT_STATUS_LABELS.unpaid },
  { value: 'part_paid', label: PAYMENT_STATUS_LABELS.part_paid },
  { value: 'paid', label: PAYMENT_STATUS_LABELS.paid },
];

/** Only an issued invoice has a payment state, so a draft or discarded status clears it. */
function withStatus(current: InvoiceFilters, choice: StatusChoice): InvoiceFilters {
  const status = choice === 'any' ? undefined : choice;
  const keepsPayment = status === undefined || status === 'issued';
  return {
    ...current,
    status,
    paymentStatus: keepsPayment ? current.paymentStatus : undefined,
  };
}

/** Choosing a payment state means issued invoices, so a draft or discarded status is cleared. */
function withPayment(current: InvoiceFilters, choice: PaymentChoice): InvoiceFilters {
  if (choice === 'any') return { ...current, paymentStatus: undefined };
  const keepsStatus = current.status === undefined || current.status === 'issued';
  return { ...current, paymentStatus: choice, status: keepsStatus ? current.status : undefined };
}

/** Every invoice we have drafted or issued, newest first, across tenants. */
export function InvoicesScreen() {
  const [filters, setFilters] = useState<InvoiceFilters>({});
  const invoices = useInfiniteQuery(invoicesQuery(filters));
  const items = invoices.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = Boolean(filters.organisationId ?? filters.status ?? filters.paymentStatus);

  return (
    <Page crumbs={<Crumb current>Invoices</Crumb>}>
      <PageHeader
        title="Invoices"
        description="Our NPR VAT invoices to tenants. Draft a new one from the tenant’s billing tab."
        actions={
          <Button variant="secondary" asChild>
            <Link to="/billing/fiscal-years">
              <CalendarRange aria-hidden="true" />
              Fiscal years
            </Link>
          </Button>
        }
      />
      <div role="search" className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="sm:max-w-64 sm:flex-1">
          <TenantPicker
            aria-label="Filter by tenant"
            placeholder="Any tenant"
            clearable
            value={filters.organisationId ?? null}
            onChange={(organisationId) =>
              setFilters((current) => ({ ...current, organisationId: organisationId ?? undefined }))
            }
          />
        </div>
        <SegmentedControl
          aria-label="Filter by status"
          className="sm:w-auto"
          value={filters.status ?? 'any'}
          onChange={(status) => setFilters((current) => withStatus(current, status))}
          options={STATUS_OPTIONS}
        />
        <Select
          aria-label="Filter by payment state"
          className="sm:max-w-48"
          value={filters.paymentStatus ?? 'any'}
          onChange={(payment) => setFilters((current) => withPayment(current, payment))}
          options={PAYMENT_OPTIONS}
        />
        {filtered ? (
          <Button variant="quiet" size="sm" onClick={() => setFilters({})}>
            <X aria-hidden="true" />
            Clear filters
          </Button>
        ) : null}
      </div>
      {invoices.isPending ? (
        <ListSkeleton label="Loading invoices" />
      ) : invoices.isError ? (
        <ErrorState error={invoices.error} onRetry={() => void invoices.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={filtered ? 'No invoices match' : 'No invoices yet'}
          description={
            filtered
              ? 'Try another tenant, status or payment state, or clear the filters.'
              : 'Invoices appear here once you draft one from a tenant’s billing tab.'
          }
        />
      ) : (
        <InvoiceList invoices={items} showOrganisation />
      )}
      <LoadMore
        hasMore={invoices.hasNextPage}
        loading={invoices.isFetchingNextPage}
        onLoad={() => void invoices.fetchNextPage()}
      />
    </Page>
  );
}
