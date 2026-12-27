import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { startLoading } from '@/lib/query-client';
import { tenantsQuery } from '@/lib/admin-api';
import { TenantsScreen } from '@/screens/tenants';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/')({
  head: () => pageHead('Tenants'),
  loader: ({ context }) => {
    startLoading(context.queryClient.infiniteQuery(tenantsQuery('')));
  },
  component: Tenants,
});

function Tenants() {
  const { session } = Route.useRouteContext();
  return <TenantsScreen canCreate={canAdmin(session.staff.roles, 'tenant.create')} />;
}
