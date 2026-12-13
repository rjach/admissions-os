import {
  can,
  INVOICE_PAYMENT_STATUSES,
  RECEIPT_STATES,
  REFUND_STATUSES,
  type InvoicePaymentStatus,
  type ReceiptState,
  type RefundStatus,
  type Role,
} from '@aos/shared';
import { Button, Crumb, ListSkeleton, Page, PageHeader, Select, TabBar, TabBarItem } from '@aos/ui';
import { useInfiniteQuery, type UseInfiniteQueryResult } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { FilePlus2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import * as z from 'zod/mini';
import { InvoiceRow, ReceiptRow, RefundRow } from '@/components/fees/fee-rows';
import { IssueInvoiceDialog } from '@/components/fees/issue-invoice-dialog';
import { SchedulePanel } from '@/components/fees/schedule-panel';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { FilterBar, RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import {
  invoiceListQueryOptions,
  owedAfterRefusalQueryOptions,
  receiptListQueryOptions,
  refundListQueryOptions,
  scheduleListQueryOptions,
} from '@/lib/fees-api';
import {
  FEE_CURRENCY_CODE,
  INVOICE_STATUS_LABELS,
  RECEIPT_STATE_LABELS,
  REFUND_STATUS_LABELS,
} from '@/lib/fees-labels';
import { formatMoney } from '@/lib/money';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Fees</Crumb>;

/**
 * Written out, not imported: validateSearch stays in the first download, and
 * importing the fee constants would bring the fees schema module with it (L-004).
 * Each status is checked against its own view's list in the screen.
 */
const VIEWS = {
  invoices: 'invoices',
  receipts: 'receipts',
  refunds: 'refunds',
  owed: 'owed',
  schedule: 'schedule',
} as const;
type FeeView = keyof typeof VIEWS;

const FEES_SEARCH = {
  view: z.enum(VIEWS),
  status: z.string().check(z.regex(/^[a-z_]{1,20}$/)),
};
interface FeesSearch {
  view?: FeeView;
  status?: string;
}

const TABS: readonly { view: FeeView; label: string }[] = [
  { view: 'invoices', label: 'Invoices' },
  { view: 'receipts', label: 'Receipts' },
  { view: 'refunds', label: 'Refunds' },
  { view: 'owed', label: 'Owed after refusal' },
  { view: 'schedule', label: 'Schedule' },
];

const ALL = 'all';

function statusIn<Code extends string>(codes: readonly Code[], value?: string): Code | undefined {
  return codes.find((code) => code === value);
}

/** `/fees`: invoices, receipts, refunds, refunds owed after a refusal, and the fee schedule. */
export const Route = createFileRoute('/_authed/fees/')({
  head: () => pageHead('Fees'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): FeesSearch => pickValidSearch(FEES_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'fee.read')) return;
    const { queryClient } = context;
    switch (deps.view ?? 'invoices') {
      case 'receipts':
        await queryClient.infiniteQuery(
          receiptListQueryOptions(statusIn(RECEIPT_STATES, deps.status)),
        );
        return;
      case 'refunds':
        await queryClient.infiniteQuery(
          refundListQueryOptions(statusIn(REFUND_STATUSES, deps.status)),
        );
        return;
      case 'owed':
        await queryClient.infiniteQuery(owedAfterRefusalQueryOptions());
        return;
      case 'schedule':
        await queryClient.infiniteQuery(scheduleListQueryOptions('active'));
        return;
      case 'invoices':
        await queryClient.infiniteQuery(
          invoiceListQueryOptions(statusIn(INVOICE_PAYMENT_STATUSES, deps.status)),
        );
    }
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading fees" filters={1} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: FeesScreen,
});

function FeesScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'fee.read')) return <PageNoAccess crumbs={crumbs} />;
  return <FeesBody role={role} />;
}

function FeesBody({ role }: { role: Role }) {
  const search = Route.useSearch();
  const view = search.view ?? 'invoices';
  const [issuing, setIssuing] = useState(false);

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Fees"
        description="Invoices from your fee schedule, payments received by bank or digital channel, and refunds."
        actions={
          can(role, 'invoice.issue') ? (
            <Button onClick={() => setIssuing(true)}>
              <FilePlus2 aria-hidden="true" />
              Issue invoice
            </Button>
          ) : null
        }
      />
      <TabBar label="Fees">
        {TABS.map((tab) => (
          <TabBarItem key={tab.view}>
            {/*
              The router marks a link current when its search is part of the address's.
              The current tab links to the address as it is and the others to their bare
              view, with exact matching, so only the current one is marked.
            */}
            <Link
              to="/fees"
              search={
                tab.view === view ? search : tab.view === 'invoices' ? {} : { view: tab.view }
              }
              activeOptions={{ exact: true, includeSearch: true }}
            >
              {tab.label}
            </Link>
          </TabBarItem>
        ))}
      </TabBar>
      <FeeViewBody view={view} status={search.status} role={role} />
      {issuing ? (
        <IssueInvoiceDialog
          canOverride={can(role, 'fee.override')}
          canSetVatNumber={can(role, 'organisation.update')}
          onClose={() => setIssuing(false)}
        />
      ) : null}
    </Page>
  );
}

function FeeViewBody({ view, status, role }: { view: FeeView; status?: string; role: Role }) {
  switch (view) {
    case 'receipts':
      return <ReceiptsView state={statusIn(RECEIPT_STATES, status)} role={role} />;
    case 'refunds':
      return <RefundsView status={statusIn(REFUND_STATUSES, status)} role={role} />;
    case 'owed':
      return <OwedView />;
    case 'schedule':
      return <SchedulePanel role={role} />;
    case 'invoices':
      return <InvoicesView status={statusIn(INVOICE_PAYMENT_STATUSES, status)} role={role} />;
  }
}

function useStatusFilter() {
  const navigate = useNavigate({ from: Route.fullPath });
  return (status: string) =>
    void navigate({
      search: (previous) => ({
        ...previous,
        status: status === ALL ? undefined : status,
      }),
      replace: true,
    });
}

/** A status filter above a list. "All" clears it. */
function StatusFilter<Code extends string>({
  value,
  codes,
  labels,
  label,
}: {
  value?: Code;
  codes: readonly Code[];
  labels: Record<Code, string>;
  label: string;
}) {
  const setStatus = useStatusFilter();
  return (
    <FilterBar>
      <Select<string>
        value={value ?? ALL}
        onChange={setStatus}
        aria-label={label}
        options={[
          { value: ALL, label: 'All' },
          ...codes.map((code) => ({ value: code, label: labels[code] })),
        ]}
      />
    </FilterBar>
  );
}

interface Paged<Item> {
  items: Item[];
  nextCursor: string | null;
}

/**
 * A paged list with its loading, error, empty and filtered-empty states.
 * A filtered list that matches nothing offers to clear the filter.
 */
function PagedList<Item>({
  query,
  label,
  filtered,
  empty,
  renderRow,
}: {
  query: UseInfiniteQueryResult<{ pages: Paged<Item>[] }>;
  label: string;
  filtered: boolean;
  empty: { title: string; description: string };
  renderRow: (item: Item) => ReactNode;
}) {
  const setStatus = useStatusFilter();
  if (query.isPending) return <ListSkeleton rows={6} label={`Loading ${label.toLowerCase()}`} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return filtered ? (
      <NoResultsState
        title="Nothing matches this filter"
        description="Choose another status, or show them all."
        action={
          <Button variant="secondary" size="sm" onClick={() => setStatus(ALL)}>
            Show all
          </Button>
        }
      />
    ) : (
      <NoRecordsState {...empty} />
    );
  }
  return (
    <>
      <RecordList label={label}>{items.map(renderRow)}</RecordList>
      <ShowMore {...query} failedText={`Could not load more ${label.toLowerCase()}. Try again.`} />
    </>
  );
}

function InvoicesView({ status, role }: { status?: InvoicePaymentStatus; role: Role }) {
  const query = useInfiniteQuery(invoiceListQueryOptions(status));
  return (
    <>
      <StatusFilter
        value={status}
        codes={INVOICE_PAYMENT_STATUSES}
        labels={INVOICE_STATUS_LABELS}
        label="Invoice status"
      />
      <PagedList
        query={query}
        label="Invoices"
        filtered={status !== undefined}
        empty={{
          title: 'No invoices yet',
          description:
            'Invoices you issue from the fee schedule appear here, with what is still outstanding on each.',
        }}
        renderRow={(invoice) => (
          <InvoiceRow key={invoice.id} invoice={invoice} role={role} showStudent />
        )}
      />
    </>
  );
}

function ReceiptsView({ state, role }: { state?: ReceiptState; role: Role }) {
  const query = useInfiniteQuery(receiptListQueryOptions(state));
  return (
    <>
      <StatusFilter
        value={state}
        codes={RECEIPT_STATES}
        labels={RECEIPT_STATE_LABELS}
        label="Receipt state"
      />
      <PagedList
        query={query}
        label="Receipts"
        filtered={state !== undefined}
        empty={{
          title: 'No receipts yet',
          description:
            'Record a payment against an invoice when it reaches your bank. Each gets a receipt number.',
        }}
        renderRow={(receipt) => (
          <ReceiptRow key={receipt.id} receipt={receipt} role={role} showStudent />
        )}
      />
    </>
  );
}

function RefundsView({ status, role }: { status?: RefundStatus; role: Role }) {
  const query = useInfiniteQuery(refundListQueryOptions(status));
  return (
    <>
      <StatusFilter
        value={status}
        codes={REFUND_STATUSES}
        labels={REFUND_STATUS_LABELS}
        label="Refund status"
      />
      <PagedList
        query={query}
        label="Refunds"
        filtered={status !== undefined}
        empty={{
          title: 'No refunds yet',
          description:
            'Refunds are requested from a student’s fees. The owner approves or declines each, then the payment is recorded.',
        }}
        renderRow={(refund) => (
          <RefundRow key={refund.id} refund={refund} role={role} showStudent />
        )}
      />
    </>
  );
}

function OwedView() {
  const query = useInfiniteQuery(owedAfterRefusalQueryOptions());
  return (
    <div className="grid gap-4">
      <p className="text-muted-foreground text-[13px]">
        Students with a refused visa and a refund still owed under the refund terms in your own fee
        schedule: what was received for each fee times its refund share, less refunds already paid.
      </p>
      <PagedList
        query={query}
        label="Refunds owed after a refusal"
        filtered={false}
        empty={{
          title: 'No refunds owed after a refusal',
          description:
            'When a student’s visa is refused and your fee schedule gives a refund share, the amount still owed appears here.',
        }}
        renderRow={(owed) => (
          <RecordRow key={owed.student.id} className="flex-wrap">
            <Link
              to="/fees/students/$studentId"
              params={{ studentId: owed.student.id }}
              className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
            >
              {owed.student.fullName}
            </Link>
            <span className="tabular text-[13px]">{`${formatMoney(owed.owedMinor, FEE_CURRENCY_CODE)} owed`}</span>
          </RecordRow>
        )}
      />
    </div>
  );
}
