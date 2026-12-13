import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { tenantQuery } from '@/lib/admin-api';
import { startLoading } from '@/lib/query-client';
import { supportRequestsQuery } from '@/lib/support-api';
import { SupportAccessScreen } from '@/screens/support-access';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/$organisationId/support')({
  head: () => pageHead('Support access', 'Tenant'),
  loader: ({ context, params }) => {
    if (!canAdmin(context.session.staff.roles, 'support_access.read')) return;
    startLoading(context.queryClient.query(tenantQuery(params.organisationId)));
    startLoading(context.queryClient.infiniteQuery(supportRequestsQuery(params.organisationId)));
  },
  component: SupportAccess,
});

function SupportAccess() {
  const { organisationId } = Route.useParams();
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'support_access.read')) return <NoAccessState />;
  return (
    <SupportAccessScreen
      organisationId={organisationId}
      canManage={canAdmin(session.staff.roles, 'support_access.manage')}
    />
  );
}
