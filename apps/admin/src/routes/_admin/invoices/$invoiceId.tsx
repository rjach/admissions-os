import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { invoiceQuery } from '@/lib/billing-api';
import { startLoading } from '@/lib/query-client';
import { InvoiceScreen } from '@/screens/invoice';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/invoices/$invoiceId')({
  head: () => pageHead('Invoice', 'Invoices'),
  loader: ({ context, params }) => {
    if (!canAdmin(context.session.staff.roles, 'billing.read')) return;
    startLoading(context.queryClient.query(invoiceQuery(params.invoiceId)));
  },
  component: Invoice,
});

function Invoice() {
  const { invoiceId } = Route.useParams();
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'billing.read')) return <NoAccessState />;
  return (
    <InvoiceScreen
      invoiceId={invoiceId}
      canManage={canAdmin(session.staff.roles, 'billing.manage')}
    />
  );
}
