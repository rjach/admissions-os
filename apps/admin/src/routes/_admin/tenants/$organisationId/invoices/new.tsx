import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { tenantQuery } from '@/lib/admin-api';
import { tenantBillingQuery } from '@/lib/billing-api';
import { startLoading } from '@/lib/query-client';
import { DraftInvoiceScreen } from '@/screens/draft-invoice';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/$organisationId/invoices/new')({
  head: () => pageHead('New invoice', 'Tenant'),
  loader: ({ context, params }) => {
    if (!canAdmin(context.session.staff.roles, 'billing.manage')) return;
    startLoading(context.queryClient.query(tenantQuery(params.organisationId)));
    startLoading(context.queryClient.query(tenantBillingQuery(params.organisationId)));
  },
  component: DraftInvoice,
});

function DraftInvoice() {
  const { organisationId } = Route.useParams();
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'billing.manage')) return <NoAccessState />;
  return <DraftInvoiceScreen organisationId={organisationId} />;
}
