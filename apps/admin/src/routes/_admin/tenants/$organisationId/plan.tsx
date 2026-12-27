import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { startLoading } from '@/lib/query-client';
import { NoAccessState } from '@/components/states';
import { plansQuery, tenantQuery } from '@/lib/admin-api';
import { ChangePlanScreen } from '@/screens/change-plan';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/tenants/$organisationId/plan')({
  head: () => pageHead('Change plan', 'Tenant'),
  loader: ({ context, params }) => {
    startLoading(context.queryClient.query(tenantQuery(params.organisationId)));
    startLoading(context.queryClient.query(plansQuery));
  },
  component: ChangePlan,
});

function ChangePlan() {
  const { organisationId } = Route.useParams();
  const { session } = Route.useRouteContext();
  if (!canAdmin(session.staff.roles, 'plan.change')) return <NoAccessState />;
  return (
    <ChangePlanScreen
      organisationId={organisationId}
      canSetCustomPrice={canAdmin(session.staff.roles, 'plan.custom_price')}
    />
  );
}
