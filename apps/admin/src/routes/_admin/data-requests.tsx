import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { startLoading } from '@/lib/query-client';
import { dataRequestsQuery } from '@/lib/support-api';
import { DataRequestsScreen } from '@/screens/data-requests';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/data-requests')({
  head: () => pageHead('Data requests'),
  loader: ({ context }) => {
    if (!canAdmin(context.session.staff.roles, 'organisation_data_request.read')) return;
    startLoading(context.queryClient.infiniteQuery(dataRequestsQuery({})));
  },
  component: DataRequests,
});

function DataRequests() {
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'organisation_data_request.read')) return <NoAccessState />;
  return <DataRequestsScreen />;
}
