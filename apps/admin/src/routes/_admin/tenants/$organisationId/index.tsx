import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { startLoading } from '@/lib/query-client';
import { tenantQuery } from '@/lib/admin-api';
import { TenantDetailScreen } from '@/screens/tenant-detail';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/$organisationId/')({
  head: () => pageHead('Tenant'),
  loader: ({ context, params }) => {
    startLoading(context.queryClient.query(tenantQuery(params.organisationId)));
  },
  component: TenantDetail,
});

function TenantDetail() {
  const { organisationId } = Route.useParams();
  const { session } = Route.useRouteContext();
  return (
    <TenantDetailScreen
      organisationId={organisationId}
      canChangePlan={canAdmin(session.staff.roles, 'plan.change')}
      canSuspend={canAdmin(session.staff.roles, 'tenant.suspend')}
    />
  );
}
