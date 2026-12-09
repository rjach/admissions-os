import { Button, Crumb, ListSkeleton, Page, PageHeader, SegmentedControl } from '@aos/ui';
import type { PlatformInvoiceStatus } from '@aos/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CalendarRange, X } from 'lucide-react';
import { useState } from 'react';
import { InvoiceList } from '@/components/invoice-list';
import { LoadMore } from '@/components/load-more';
import { ErrorState, NoRecordsState } from '@/components/states';
import { TenantPicker } from '@/components/tenant-picker';
import { invoicesQuery, type InvoiceFilters } from '@/lib/billing-api';
import { INVOICE_STATUS_LABELS } from '@/lib/billing-labels';

type StatusChoice = PlatformInvoiceStatus | 'any';

const STATUS_OPTIONS: { value: StatusChoice; label: string }[] = [
  { value: 'any', label: 'All' },
  { value: 'draft', label: INVOICE_STATUS_LABELS.draft },
  { value: 'issued', label: INVOICE_STATUS_LABELS.issued },
  { value: 'discarded', label: INVOICE_STATUS_LABELS.discarded },
];

/** Every invoice we have drafted or issued, newest first, across tenants. */
export function InvoicesScreen() {
  const [filters, setFilters] = useState<InvoiceFilters>({});
  const invoices = useInfiniteQuery(invoicesQuery(filters));
  const items = invoices.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = Boolean(filters.organisationId ?? filters.status);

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
          onChange={(status) =>
            setFilters((current) => ({
              ...current,
              status: status === 'any' ? undefined : status,
            }))
          }
          options={STATUS_OPTIONS}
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
              ? 'Try another tenant or status, or clear the filters.'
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
