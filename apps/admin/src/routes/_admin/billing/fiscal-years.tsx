import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { NoAccessState } from '@/components/states';
import { fiscalYearsQuery } from '@/lib/billing-api';
import { startLoading } from '@/lib/query-client';
import { FiscalYearsScreen } from '@/screens/fiscal-years';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/billing/fiscal-years')({
  head: () => pageHead('Fiscal years'),
  loader: ({ context }) => {
    if (!canAdmin(context.session.staff.roles, 'billing.read')) return;
    startLoading(context.queryClient.query(fiscalYearsQuery));
  },
  component: FiscalYears,
});

function FiscalYears() {
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'billing.read')) return <NoAccessState />;
  return <FiscalYearsScreen canStart={canAdmin(session.staff.roles, 'fiscal_year.start')} />;
}
