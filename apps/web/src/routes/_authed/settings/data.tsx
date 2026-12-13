import { can } from '@aos/shared';
import { Crumb, ListSkeleton, Page, PageHeader, Section } from '@aos/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { OrganisationDataRequestRows } from '@/components/organisation-data/data-request-list';
import { DeletionSection } from '@/components/organisation-data/deletion-section';
import { ExportSection } from '@/components/organisation-data/export-section';
import { RetentionTable } from '@/components/organisation-data/retention-table';
import { ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import {
  organisationDataRequestsQueryOptions,
  retentionScheduleQueryOptions,
} from '@/lib/security-api';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Data</Crumb>
  </>
);

/**
 * `/settings/data`: the owner's full export and deletion request, and the
 * retention schedule, read only. Managers see the schedule alone. The export
 * and the deletion request stay open while the organisation is suspended.
 */
export const Route = createFileRoute('/_authed/settings/data')({
  head: () => pageHead('Data', 'Settings'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    const { role } = context.session;
    if (!can(role, 'retention.read')) return;
    await Promise.all([
      context.queryClient.query(retentionScheduleQueryOptions),
      can(role, 'organisation_data_request.read')
        ? context.queryClient.infiniteQuery(organisationDataRequestsQueryOptions)
        : undefined,
    ]);
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading data settings" />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: DataScreen,
});

function DataScreen() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  if (!can(session.role, 'retention.read')) return <PageNoAccess crumbs={crumbs} />;
  const isOwner = can(session.role, 'organisation_data_request.read');
  // Support only reads; the API refuses the export and deletion to a support session too.
  const canAct = isOwner && !session.support;
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Data"
        description="Take a full copy of your organisation’s records, ask for the organisation to be deleted, and see how long records are kept."
      />
      <div className="grid gap-10">
        {isOwner ? (
          <OwnerRequests organisationName={session.organisation.name} canAct={canAct} />
        ) : null}
        <Retention />
      </div>
    </Page>
  );
}

function OwnerRequests({
  organisationName,
  canAct,
}: {
  organisationName: string;
  canAct: boolean;
}) {
  const requests = useInfiniteQuery(organisationDataRequestsQueryOptions);
  const items = requests.data?.pages.flatMap((page) => page.items) ?? [];
  const preparing = items.some(
    (request) =>
      request.kind === 'export' &&
      (request.status === 'requested' || request.status === 'in_progress'),
  );
  const deletionOpen = items.some(
    (request) => request.kind === 'deletion' && request.status === 'requested',
  );
  return (
    <>
      <ExportSection
        organisationName={organisationName}
        preparing={preparing}
        canRequest={canAct}
      />
      <Section
        title="Your requests"
        description="Exports and deletion requests, newest first."
        card={false}
      >
        {requests.isPending ? (
          <ListSkeleton rows={2} label="Loading requests" />
        ) : requests.isError ? (
          <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
        ) : items.length === 0 ? (
          <NoRecordsState
            title="No requests yet"
            description="When you ask for an export or for the organisation to be deleted, the request appears here with its progress."
          />
        ) : (
          <>
            <OrganisationDataRequestRows requests={items} canAct={canAct} />
            <ShowMore
              hasNextPage={requests.hasNextPage}
              isFetchingNextPage={requests.isFetchingNextPage}
              isFetchNextPageError={requests.isFetchNextPageError}
              fetchNextPage={requests.fetchNextPage}
              failedText="Could not load more requests. Try again."
            />
          </>
        )}
      </Section>
      <DeletionSection
        organisationName={organisationName}
        open={deletionOpen}
        canRequest={canAct && !requests.isPending && !requests.isError}
      />
    </>
  );
}

function Retention() {
  const schedule = useQuery(retentionScheduleQueryOptions);
  if (schedule.isPending) return <ListSkeleton rows={6} label="Loading the retention schedule" />;
  if (schedule.isError) {
    return <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />;
  }
  return <RetentionTable schedule={schedule.data} />;
}
