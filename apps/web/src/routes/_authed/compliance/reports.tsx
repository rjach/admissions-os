import { can } from '@aos/shared';
import { Crumb, Page, PageHeader } from '@aos/ui';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ReportsSkeleton } from '@/components/compliance/compliance-skeletons';
import { ReportBuilder } from '@/components/compliance/report-builder';
import { SavedReports } from '@/components/compliance/saved-reports';
import { PageError, PageNoAccess } from '@/components/page-states';
import { reportListQueryOptions } from '@/lib/compliance-api';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb current>Reports</Crumb>
  </>
);

/** `/compliance/reports`: the quarterly and annual reports, saved copies and the fee ledger. Owner only. */
export const Route = createFileRoute('/_authed/compliance/reports')({
  head: () => pageHead('Reports', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'compliance_report.manage')) return;
    await context.queryClient.infiniteQuery(reportListQueryOptions);
  },
  pendingComponent: () => <ReportsSkeleton crumbs={crumbs} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: ReportsScreen,
});

function ReportsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'compliance_report.manage')) return <PageNoAccess crumbs={crumbs} />;
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Reports"
        description="Build the quarterly or annual report from your records for a period you choose, save a copy, and export it as CSV. The layout is a default of ours, not the ministry’s form: copy the figures into the form the ministry asks for."
      />
      <div className="grid gap-8">
        <ReportBuilder />
        <SavedReports />
      </div>
    </Page>
  );
}
