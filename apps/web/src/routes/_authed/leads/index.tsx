import { can, LEAD_SOURCES, LEAD_STAGES, ObjectIdSchema, type Role } from '@aos/shared';
import {
  Button,
  buttonVariants,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  SegmentedControl,
} from '@aos/ui';
import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Columns3, List, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import * as z from 'zod/mini';
import { LeadBoard } from '@/components/leads/lead-board';
import { LeadRow } from '@/components/leads/lead-row';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { BranchFilter, CodeFilter, MemberPicker, useBranchNames } from '@/components/pickers';
import { FilterBar, RecordList, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, optionsOf } from '@/lib/labels';
import { leadBoardQueryOptions, leadListQueryOptions, type LeadFilters } from '@/lib/leads-api';
import { directoryQueryOptions } from '@/lib/members-api';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Leads</Crumb>;

const LEAD_SEARCH = {
  view: z.enum(['list', 'board']),
  stage: z.enum(LEAD_STAGES),
  source: z.enum(LEAD_SOURCES),
  branchId: ObjectIdSchema,
  ownerMemberId: ObjectIdSchema,
};

type LeadSearch = ReturnType<typeof pickValidSearch<typeof LEAD_SEARCH>>;

/** A counsellor sees only the leads they own, so a filter on owner would offer them nothing. */
function filtersOnOwner(role: Role): boolean {
  return role !== 'counsellor';
}

function filtersOf(search: LeadSearch): LeadFilters {
  return {
    stage: search.stage,
    source: search.source,
    branchId: search.branchId,
    ownerMemberId: search.ownerMemberId,
  };
}

function prefetchPickers(queryClient: QueryClient) {
  // Names for branches and owners. Not awaited: the list does not wait for them.
  void queryClient.query(branchPickerQueryOptions).catch(ignorePrefetchFailure);
  void queryClient.query(directoryQueryOptions).catch(ignorePrefetchFailure);
}

export const Route = createFileRoute('/_authed/leads/')({
  head: () => pageHead('Leads'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>) => pickValidSearch(LEAD_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'lead.read')) return;
    prefetchPickers(context.queryClient);
    if (deps.view === 'board') {
      await context.queryClient.query(
        leadBoardQueryOptions({ branchId: deps.branchId, ownerMemberId: deps.ownerMemberId }),
      );
      return;
    }
    await context.queryClient.infiniteQuery(leadListQueryOptions(filtersOf(deps)));
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading leads" filters={4} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: LeadsScreen,
});

function LeadsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'lead.read')) return <PageNoAccess crumbs={crumbs} />;
  return <LeadsBody role={role} />;
}

function LeadsBody({ role }: { role: Role }) {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const view = search.view ?? 'list';
  const setSearch = (next: Partial<LeadSearch>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const hasFilters = Boolean(
    search.stage ?? search.source ?? search.branchId ?? search.ownerMemberId,
  );
  const clearFilters = () =>
    void navigate({ search: { ...(search.view ? { view: search.view } : {}) }, replace: true });
  const newLead = can(role, 'lead.create') ? (
    <Link to="/leads/new" className={buttonVariants()}>
      <Plus aria-hidden="true" />
      New enquiry
    </Link>
  ) : null;

  return (
    <Page crumbs={crumbs} width="wide">
      <PageHeader
        title="Leads"
        description="Enquiries from walk-ins, calls and messages, until they become students."
        actions={
          <>
            <SegmentedControl
              aria-label="View"
              className="w-44"
              value={view}
              onChange={(next) => setSearch({ view: next })}
              options={[
                { value: 'list', label: 'List', icon: <List aria-hidden="true" /> },
                { value: 'board', label: 'Board', icon: <Columns3 aria-hidden="true" /> },
              ]}
            />
            {newLead}
          </>
        }
      />
      <FilterBar>
        {view === 'list' ? (
          <>
            <CodeFilter
              label="Stage"
              allLabel="All stages"
              value={search.stage}
              onChange={(stage) => setSearch({ stage })}
              options={optionsOf(LEAD_STAGES, LEAD_STAGE_LABELS)}
            />
            <CodeFilter
              label="Source"
              allLabel="All sources"
              value={search.source}
              onChange={(source) => setSearch({ source })}
              options={optionsOf(LEAD_SOURCES, LEAD_SOURCE_LABELS)}
            />
          </>
        ) : null}
        <BranchFilter value={search.branchId} onChange={(branchId) => setSearch({ branchId })} />
        {filtersOnOwner(role) ? (
          <MemberPicker
            aria-label="Owner"
            value={search.ownerMemberId ?? null}
            onChange={(ownerMemberId) => setSearch({ ownerMemberId: ownerMemberId ?? undefined })}
            placeholder="Any owner"
            clearable
          />
        ) : null}
        {hasFilters ? (
          <Button variant="quiet" size="sm" onClick={clearFilters} className="justify-self-start">
            Clear filters
          </Button>
        ) : null}
      </FilterBar>
      {view === 'board' ? (
        <BoardView
          search={search}
          onShowStage={(stage) => setSearch({ view: 'list', stage })}
          newLead={newLead}
        />
      ) : (
        <ListView
          search={search}
          hasFilters={hasFilters}
          onClear={clearFilters}
          newLead={newLead}
        />
      )}
    </Page>
  );
}

function ListView({
  search,
  hasFilters,
  onClear,
  newLead,
}: {
  search: LeadSearch;
  hasFilters: boolean;
  onClear: () => void;
  newLead: ReactNode;
}) {
  const leads = useInfiniteQuery(leadListQueryOptions(filtersOf(search)));
  const branchName = useBranchNames();
  const now = new Date();
  if (leads.isPending) return <ListSkeleton rows={6} label="Loading leads" />;
  if (leads.isError) return <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />;
  const rows = leads.data.pages.flatMap((page) => page.items);
  if (rows.length === 0) {
    return hasFilters ? (
      <NoResultsState
        title="No leads match these filters"
        description="Try another stage, source, branch or owner."
        action={
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    ) : (
      <NoRecordsState
        title="No enquiries yet"
        description="Walk-ins, calls and messages you record appear here, with their stage and next action."
        action={newLead}
      />
    );
  }
  return (
    <>
      <RecordList label="Leads">
        {rows.map((lead) => (
          <LeadRow key={lead.id} lead={lead} branchName={branchName(lead.branchId)} now={now} />
        ))}
      </RecordList>
      <ShowMore {...leads} failedText="Could not load more leads. Try again." />
    </>
  );
}

function BoardView({
  search,
  onShowStage,
  newLead,
}: {
  search: LeadSearch;
  onShowStage: (stage: z.infer<typeof LEAD_SEARCH.stage>) => void;
  newLead: ReactNode;
}) {
  const board = useQuery(
    leadBoardQueryOptions({ branchId: search.branchId, ownerMemberId: search.ownerMemberId }),
  );
  if (board.isPending) return <ListSkeleton rows={4} label="Loading the board" />;
  if (board.isError) return <ErrorState error={board.error} onRetry={() => void board.refetch()} />;
  if (board.data.columns.every((column) => column.count === 0)) {
    return (
      <NoRecordsState
        title="No enquiries yet"
        description="Each enquiry appears in the column for its stage."
        action={newLead}
      />
    );
  }
  return <LeadBoard board={board.data} onShowStage={onShowStage} />;
}
