import { can, ObjectIdSchema, type QUEUED_FILE_REVIEW_STATES, type Role } from '@aos/shared';
import { Button, Crumb, ListSkeleton, Page, PageHeader } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { ReviewQueueRow } from '@/components/documents/review-queue-row';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { BranchFilter, CodeFilter, MemberPicker, useBranchNames } from '@/components/pickers';
import { FilterBar, RecordList, ShowMore } from '@/components/record-list';
import { AllDoneState, ErrorState, NoResultsState } from '@/components/states';
import { reviewQueueQueryOptions, type ReviewQueueFilters } from '@/lib/documents-api';
import { FILE_REVIEW_STATE_LABELS } from '@/lib/document-labels';
import { directoryQueryOptions } from '@/lib/members-api';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Review</Crumb>;

type QueuedState = (typeof QUEUED_FILE_REVIEW_STATES)[number];

/**
 * Written out, not imported: validateSearch stays in the first download, and
 * importing the constant would bring the whole documents schema module with
 * it (L-004). The Record type makes the compiler reject a missing or extra state.
 */
const QUEUED_STATES: Record<QueuedState, QueuedState> = {
  documents_awaiting_review: 'documents_awaiting_review',
  ready_for_approval: 'ready_for_approval',
};

/** IDs and codes only: the queue's filters may sit in the address. */
const REVIEW_SEARCH = {
  state: z.enum(QUEUED_STATES),
  documentationOfficerMemberId: ObjectIdSchema,
  branchId: ObjectIdSchema,
};

const OFFICER_ROLES: readonly Role[] = ['documentation_officer', 'branch_manager', 'owner'];
const STATE_OPTIONS = Object.values(QUEUED_STATES).map((state) => ({
  value: state,
  label: FILE_REVIEW_STATE_LABELS[state],
}));

/** `/review`: the files waiting for a reviewer or for file approval, longest wait first. */
export const Route = createFileRoute('/_authed/review/')({
  head: () => pageHead('Review'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): ReviewQueueFilters =>
    pickValidSearch(REVIEW_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'review.read')) return;
    void context.queryClient.query(branchPickerQueryOptions).catch(ignorePrefetchFailure);
    void context.queryClient.query(directoryQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.infiniteQuery(reviewQueueQueryOptions(deps));
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading the review queue" filters={3} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: ReviewQueueScreen,
});

function ReviewQueueScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'review.read')) return <PageNoAccess crumbs={crumbs} />;
  return <ReviewQueueBody role={role} />;
}

function ReviewQueueBody({ role }: { role: Role }) {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const setFilter = (next: Partial<ReviewQueueFilters>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const clearFilters = () => void navigate({ search: {}, replace: true });
  const hasFilter = Object.keys(filters).length > 0;

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Review"
        description="Files with documents waiting for review, and files ready for a named person to approve. The longest wait comes first."
      />
      <FilterBar>
        <CodeFilter
          label="Where the file stands"
          allLabel="Everything waiting"
          value={filters.state}
          onChange={(state) => setFilter({ state })}
          options={STATE_OPTIONS}
        />
        {/* A documentation officer's queue is already their own files. */}
        {role === 'documentation_officer' ? null : (
          <MemberPicker
            aria-label="Documentation officer"
            value={filters.documentationOfficerMemberId ?? null}
            onChange={(memberId) =>
              setFilter({ documentationOfficerMemberId: memberId ?? undefined })
            }
            roles={OFFICER_ROLES}
            placeholder="Any officer"
            clearable
          />
        )}
        <BranchFilter value={filters.branchId} onChange={(branchId) => setFilter({ branchId })} />
        {hasFilter ? (
          <Button variant="quiet" size="sm" onClick={clearFilters} className="justify-self-start">
            Clear filters
          </Button>
        ) : null}
      </FilterBar>
      <QueueList filters={filters} hasFilter={hasFilter} onClear={clearFilters} />
    </Page>
  );
}

function QueueList({
  filters,
  hasFilter,
  onClear,
}: {
  filters: ReviewQueueFilters;
  hasFilter: boolean;
  onClear: () => void;
}) {
  const queue = useInfiniteQuery(reviewQueueQueryOptions(filters));
  const branchName = useBranchNames();
  if (queue.isPending) return <ListSkeleton rows={6} label="Loading the review queue" />;
  if (queue.isError) return <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />;
  const files = queue.data.pages.flatMap((page) => page.items);
  if (files.length === 0) {
    return hasFilter ? (
      <NoResultsState
        title="No files match these filters"
        description="Try another officer or branch, or clear the filters."
        action={
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    ) : (
      <AllDoneState
        title="Nothing is waiting for review"
        description="When a document is uploaded and passes its check, the student’s file appears here."
      />
    );
  }
  return (
    <>
      <RecordList label="Files waiting">
        {files.map((file) => (
          <ReviewQueueRow key={file.studentId} file={file} branchName={branchName(file.branchId)} />
        ))}
      </RecordList>
      <ShowMore {...queue} failedText="Could not load more files. Try again." />
    </>
  );
}
