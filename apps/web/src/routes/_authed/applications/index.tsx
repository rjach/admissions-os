import { can, IntakeSchema, ObjectIdSchema, type ApplicationStages, type Role } from '@aos/shared';
import { Badge, Button, Crumb, formatIsoDate, Page, PageHeader, Skeleton, todayIso } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ApplicationBoard } from '@/components/applications/application-board';
import { NewApplicationDialog } from '@/components/applications/application-dialogs';
import { ProviderPicker } from '@/components/applications/record-pickers';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { IntakePicker } from '@/components/pickers';
import { FilterBar } from '@/components/record-list';
import { NoRecordsState } from '@/components/states';
import { applicationStagesQueryOptions, type BoardFilters } from '@/lib/applications-api';
import { DESTINATION_LABELS } from '@/lib/labels';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Applications</Crumb>;

/** Filters only: an ID and a month, both safe in the address. */
const BOARD_SEARCH = { providerId: ObjectIdSchema, intake: IntakeSchema };
const SKELETON_COLUMNS = 4;

/** `/applications`: every application the person may see, by stage, with stage names from the pack. */
export const Route = createFileRoute('/_authed/applications/')({
  head: () => pageHead('Applications'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): BoardFilters =>
    pickValidSearch(BOARD_SEARCH, raw),
  loader: async ({ context }) => {
    if (!can(context.session.role, 'application.read')) return;
    await context.queryClient.query(applicationStagesQueryOptions('AU'));
  },
  pendingComponent: BoardSkeleton,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="wide" />,
  component: ApplicationsScreen,
});

function BoardSkeleton() {
  return (
    <Page crumbs={crumbs} width="wide">
      <HeaderSkeleton />
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:flex" aria-hidden="true">
        <Skeleton className="h-(--control-h) lg:w-48" />
        <Skeleton className="h-(--control-h) lg:w-48" />
      </div>
      <div role="status" aria-label="Loading applications" className="flex gap-3 overflow-hidden">
        {Array.from({ length: SKELETON_COLUMNS }, (_, index) => (
          <Skeleton key={index} className="h-72 w-64 shrink-0 rounded-lg" />
        ))}
      </div>
    </Page>
  );
}

function ApplicationsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'application.read')) return <PageNoAccess crumbs={crumbs} />;
  return <ApplicationsBody role={role} />;
}

function ApplicationsBody({ role }: { role: Role }) {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: stages } = useSuspenseQuery(applicationStagesQueryOptions('AU'));
  const [adding, setAdding] = useState(false);
  const setFilter = (next: Partial<BoardFilters>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const clearFilters = () => void navigate({ search: {}, replace: true });
  const hasFilter = Object.keys(filters).length > 0;
  const total = stages.stages.reduce((sum, stage) => sum + stage.count, 0);
  const canCreate = can(role, 'application.create');
  const addButton = canCreate ? (
    <Button onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" />
      New application
    </Button>
  ) : null;

  return (
    <Page crumbs={crumbs} width="wide">
      <PageHeader
        title="Applications"
        description="Each application to a provider, by stage. Moves are recorded with who made them."
        meta={<PackNote stages={stages} />}
        actions={addButton}
      />
      <FilterBar>
        <ProviderPicker
          aria-label="Provider"
          placeholder="Any provider"
          value={filters.providerId ?? null}
          onChange={(providerId) => setFilter({ providerId: providerId ?? undefined })}
          clearable
        />
        <IntakePicker
          aria-label="Intake"
          placeholder="Any intake"
          value={filters.intake ?? null}
          onChange={(intake) => setFilter({ intake: intake ?? undefined })}
        />
        {hasFilter ? (
          <Button variant="quiet" size="sm" onClick={clearFilters} className="justify-self-start">
            Clear filters
          </Button>
        ) : null}
      </FilterBar>
      {total === 0 && !hasFilter ? (
        <NoRecordsState
          title="No applications yet"
          description={
            canCreate
              ? 'Start one from a student’s Applications tab or here. A student needs a signed agreement and an approved file first.'
              : 'Applications appear here when a counsellor starts one for a student you work with.'
          }
          action={
            canCreate ? (
              <Button size="sm" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                New application
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ApplicationBoard columns={stages.stages} filters={filters} />
      )}
      {adding ? <NewApplicationDialog onClose={() => setAdding(false)} /> : null}
    </Page>
  );
}

/** Where the stage names came from, and the pack's review date (country-rules-and-research.md). */
function PackNote({ stages }: { stages: ApplicationStages }) {
  const { pack } = stages;
  const pastReview = pack.nextReview < todayIso();
  return (
    <>
      <span>
        {`Stages from the ${DESTINATION_LABELS[stages.destinationCountry]} pack, version ${pack.version}. Next review ${formatIsoDate(pack.nextReview)}.`}
      </span>
      {pastReview ? (
        <Badge tone="warning" dot>
          Pack past its review date
        </Badge>
      ) : null}
    </>
  );
}
