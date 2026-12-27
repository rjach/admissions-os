import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { startLoading } from '@/lib/query-client';
import { NoAccessState } from '@/components/states';
import { plansQuery } from '@/lib/admin-api';
import { CreateTenantScreen } from '@/screens/create-tenant';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/new')({
  head: () => pageHead('New tenant', 'Tenants'),
  loader: ({ context }) => {
    startLoading(context.queryClient.query(plansQuery));
  },
  component: CreateTenant,
});

function CreateTenant() {
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'tenant.create')) return <NoAccessState />;
  return <CreateTenantScreen />;
}
