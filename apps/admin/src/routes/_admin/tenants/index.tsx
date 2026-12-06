import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { startLoading } from '@/lib/query-client';
import { tenantsQuery } from '@/lib/admin-api';
import { TenantsScreen } from '@/screens/tenants';

export const Route = createFileRoute('/_admin/tenants/')({
  loader: ({ context }) => {
    startLoading(context.queryClient.infiniteQuery(tenantsQuery('')));
  },
  component: Tenants,
});

function Tenants() {
  const { session } = Route.useRouteContext();
  return <TenantsScreen canCreate={canAdmin(session.staff.roles, 'tenant.create')} />;
}
