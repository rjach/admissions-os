import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { invoicesQuery } from '@/lib/billing-api';
import { startLoading } from '@/lib/query-client';
import { InvoicesScreen } from '@/screens/invoices';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/invoices/')({
  head: () => pageHead('Invoices'),
  loader: ({ context }) => {
    if (!canAdmin(context.session.staff.roles, 'billing.read')) return;
    startLoading(context.queryClient.infiniteQuery(invoicesQuery({})));
  },
  component: Invoices,
});

function Invoices() {
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'billing.read')) return <NoAccessState />;
  return <InvoicesScreen />;
}
