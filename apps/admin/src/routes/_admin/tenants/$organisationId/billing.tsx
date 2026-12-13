import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { tenantQuery } from '@/lib/admin-api';
import { invoicesQuery, tenantBillingQuery } from '@/lib/billing-api';
import { startLoading } from '@/lib/query-client';
import { TenantBillingScreen } from '@/screens/tenant-billing';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/$organisationId/billing')({
  head: () => pageHead('Billing', 'Tenant'),
  loader: ({ context, params }) => {
    if (!canAdmin(context.session.staff.roles, 'billing.read')) return;
    const { organisationId } = params;
    startLoading(context.queryClient.query(tenantQuery(organisationId)));
    startLoading(context.queryClient.query(tenantBillingQuery(organisationId)));
    startLoading(context.queryClient.infiniteQuery(invoicesQuery({ organisationId })));
  },
  component: TenantBilling,
});

function TenantBilling() {
  const { organisationId } = Route.useParams();
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'billing.read')) return <NoAccessState />;
  return (
    <TenantBillingScreen
      organisationId={organisationId}
      canManage={canAdmin(session.staff.roles, 'billing.manage')}
    />
  );
}
