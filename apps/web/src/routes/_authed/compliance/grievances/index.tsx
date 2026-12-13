import { can, GRIEVANCE_STATUSES, type GrievanceStatus } from '@aos/shared';
import { Badge, Button, Crumb, formatIsoDate, ListSkeleton, Page, PageHeader } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { MessageSquarePlus } from 'lucide-react';
import { useState } from 'react';
import * as z from 'zod/mini';
import { RecordComplaintDialog } from '@/components/compliance/record-complaint-dialog';
import { ListPageSkeleton, PageError } from '@/components/page-states';
import { CodeFilter } from '@/components/pickers';
import { FilterBar, RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { grievanceListQueryOptions } from '@/lib/compliance-api';
import {
  GRIEVANCE_CHANNEL_LABELS,
  GRIEVANCE_STATUS_LABELS,
  GRIEVANCE_STATUS_TONES,
} from '@/lib/compliance-labels';
import { optionsOf } from '@/lib/labels';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb current>Grievances</Crumb>
  </>
);

/**
 * Written out, not imported: validateSearch stays in the first download.
 * The screen checks the value against GRIEVANCE_STATUSES.
 */
const GRIEVANCE_SEARCH = { status: z.string().check(z.regex(/^[a-z_]{1,20}$/)) };

function statusIn(value?: string): GrievanceStatus | undefined {
  return GRIEVANCE_STATUSES.find((status) => status === value);
}

/** `/compliance/grievances`: the complaint register, by status. Anyone may record one. */
export const Route = createFileRoute('/_authed/compliance/grievances/')({
  head: () => pageHead('Grievances', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): { status?: string } =>
    pickValidSearch(GRIEVANCE_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'grievance.work_assigned')) return;
    await context.queryClient.infiniteQuery(grievanceListQueryOptions(statusIn(deps.status)));
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading grievances" filters={1} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: GrievancesScreen,
});

function GrievancesScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const status = statusIn(Route.useSearch().status);
  const navigate = useNavigate({ from: Route.fullPath });
  const [recording, setRecording] = useState(false);
  const managing = can(role, 'grievance.read');
  const setStatus = (next: GrievanceStatus | undefined) =>
    void navigate({ search: next ? { status: next } : {}, replace: true });

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Grievances"
        description={
          managing
            ? 'Complaints received by your offices, with every step taken. Steps are kept as written.'
            : 'Complaints assigned to you. Anyone on staff can record a complaint.'
        }
        actions={
          can(role, 'grievance.create') ? (
            <Button onClick={() => setRecording(true)}>
              <MessageSquarePlus aria-hidden="true" />
              Record a complaint
            </Button>
          ) : null
        }
      />
      <FilterBar>
        <CodeFilter
          label="Status"
          allLabel="All statuses"
          value={status}
          onChange={setStatus}
          options={optionsOf(GRIEVANCE_STATUSES, GRIEVANCE_STATUS_LABELS)}
        />
      </FilterBar>
      <GrievanceList
        status={status}
        managing={managing}
        onClearFilter={() => setStatus(undefined)}
        onRecord={() => setRecording(true)}
      />
      {recording ? (
        <RecordComplaintDialog
          canPickStudent={can(role, 'student.search')}
          onClose={() => setRecording(false)}
        />
      ) : null}
    </Page>
  );
}

function GrievanceList({
  status,
  managing,
  onClearFilter,
  onRecord,
}: {
  status?: GrievanceStatus;
  managing: boolean;
  onClearFilter: () => void;
  onRecord: () => void;
}) {
  const query = useInfiniteQuery(grievanceListQueryOptions(status));
  if (query.isPending) return <ListSkeleton rows={6} label="Loading grievances" />;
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
        title={managing ? 'No complaints recorded' : 'No complaints assigned to you'}
        description={
          managing
            ? 'Complaints your offices receive, in person, by phone or in writing, appear here with each step taken.'
            : 'When a manager assigns you a complaint, it appears here. You can still record one you receive.'
        }
        action={
          <Button variant="secondary" size="sm" onClick={onRecord}>
            Record a complaint
          </Button>
        }
      />
    );
  }
  return (
    <>
      <RecordList label="Grievances">
        {items.map((grievance) => (
          <RecordRow key={grievance.id} className="flex-wrap">
            <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
              <Link
                to="/compliance/grievances/$grievanceId"
                params={{ grievanceId: grievance.id }}
                className="truncate text-sm font-medium hover:underline"
              >
                {`Received ${formatIsoDate(grievance.receivedOn)}`}
              </Link>
              <span className="text-muted-foreground truncate text-xs">
                {`${GRIEVANCE_CHANNEL_LABELS[grievance.channel]}, ${grievance.branch.name}`}
              </span>
            </div>
            <span className="text-muted-foreground text-xs">
              {grievance.assignee ? grievance.assignee.name : 'Not assigned'}
            </span>
            <Badge tone={GRIEVANCE_STATUS_TONES[grievance.status]} dot>
              {GRIEVANCE_STATUS_LABELS[grievance.status]}
            </Badge>
          </RecordRow>
        ))}
      </RecordList>
      <ShowMore {...query} failedText="Could not load more grievances. Try again." />
    </>
  );
}
