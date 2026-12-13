import { can, DATA_REQUEST_STATUSES, type DataRequestStatus } from '@aos/shared';
import { Button, Crumb, ListSkeleton, Page, PageHeader } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { CodeFilter } from '@/components/pickers';
import { DataRequestRows } from '@/components/portal/data-request-rows';
import { FilterBar, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { optionsOf } from '@/lib/labels';
import { dataRequestListQueryOptions, dataRequestStatusIn } from '@/lib/portal-api';
import { DATA_REQUEST_DECISION_NOTE, DATA_REQUEST_STATUS_LABELS } from '@/lib/portal-labels';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb current>Data requests</Crumb>
  </>
);

/**
 * Written out, not imported: validateSearch stays in the first download.
 * The screen checks the value with dataRequestStatusIn.
 */
const DATA_REQUEST_SEARCH = { status: z.string().check(z.regex(/^[a-z_]{1,20}$/)) };

/**
 * `/compliance/data-requests`: correction and deletion requests students sent
 * from the portal, for the owner to decide. Deciding deletes nothing.
 */
export const Route = createFileRoute('/_authed/compliance/data-requests')({
  head: () => pageHead('Data requests', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): { status?: string } =>
    pickValidSearch(DATA_REQUEST_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'data_request.manage')) return;
    await context.queryClient.infiniteQuery(
      dataRequestListQueryOptions(dataRequestStatusIn(deps.status)),
    );
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading data requests" filters={1} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: DataRequestsScreen,
});

function DataRequestsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const status = dataRequestStatusIn(Route.useSearch().status);
  const navigate = useNavigate({ from: Route.fullPath });
  if (!can(role, 'data_request.manage')) return <PageNoAccess crumbs={crumbs} />;
  const setStatus = (next: DataRequestStatus | undefined) =>
    void navigate({ search: next ? { status: next } : {}, replace: true });

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Data requests"
        description={`Corrections and deletions students ask for from the portal’s privacy page. ${DATA_REQUEST_DECISION_NOTE}`}
      />
      <FilterBar>
        <CodeFilter
          label="Status"
          allLabel="All statuses"
          value={status}
          onChange={setStatus}
          options={optionsOf(DATA_REQUEST_STATUSES, DATA_REQUEST_STATUS_LABELS)}
        />
      </FilterBar>
      <DataRequestList status={status} onClearFilter={() => setStatus(undefined)} />
    </Page>
  );
}

function DataRequestList({
  status,
  onClearFilter,
}: {
  status?: DataRequestStatus;
  onClearFilter: () => void;
}) {
  const query = useInfiniteQuery(dataRequestListQueryOptions(status));
  if (query.isPending) return <ListSkeleton rows={6} label="Loading data requests" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return status ? (
      <NoResultsState
        title="Nothing matches this filter"
        description="Choose another status, or show them all."
        action={
          <Button variant="secondary" size="sm" onClick={onClearFilter}>
            Show all
          </Button>
        }
      />
    ) : (
      <NoRecordsState
        title="No data requests"
        description="When a student asks from the portal for their data to be corrected or deleted, the request appears here for you to decide."
      />
    );
  }
  return (
    <>
      <DataRequestRows requests={items} linkToStudent />
      <ShowMore {...query} failedText="Could not load more data requests. Try again." />
    </>
  );
}
