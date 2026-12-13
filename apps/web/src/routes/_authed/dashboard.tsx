import {
  can,
  LEAD_STAGES,
  STUDENT_STAGES,
  type Dashboard,
  type LeadStage,
  type StudentStage,
} from '@aos/shared';
import { buttonVariants, Crumb, Page, PageHeader, Section, Select } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { NoRecordsState } from '@/components/states';
import { dashboardQueryOptions } from '@/lib/home-api';
import { LEAD_STAGE_LABELS, STUDENT_STAGE_LABELS } from '@/lib/labels';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Dashboard</Crumb>;
const ALL_BRANCHES = 'all';

export const Route = createFileRoute('/_authed/dashboard')({
  head: () => pageHead('Dashboard'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'dashboard.read')) return;
    await context.queryClient.query(dashboardQueryOptions);
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading the dashboard" filters={1} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: DashboardScreen,
});

function DashboardScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'dashboard.read')) return <PageNoAccess crumbs={crumbs} />;
  return <DashboardBody />;
}

interface Count {
  branchId: string;
  count: number;
}

function countBy<Stage extends string>(
  rows: readonly (Count & { stage: Stage })[],
  stage: Stage,
  branchId: string,
): number {
  return rows
    .filter(
      (row) => row.stage === stage && (branchId === ALL_BRANCHES || row.branchId === branchId),
    )
    .reduce((total, row) => total + row.count, 0);
}

function StageCounts<Stage extends string>({
  title,
  description,
  stages,
  labels,
  rows,
  branchId,
}: {
  title: string;
  description: string;
  stages: readonly Stage[];
  labels: Record<Stage, string>;
  rows: readonly (Count & { stage: Stage })[];
  branchId: string;
}) {
  const counts = stages.map((stage) => ({ stage, count: countBy(rows, stage, branchId) }));
  const total = counts.reduce((sum, each) => sum + each.count, 0);
  return (
    <Section title={title} description={description}>
      <dl className="divide-y">
        {counts.map(({ stage, count }) => (
          <div key={stage} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <dt className="text-muted-foreground text-[13px]">{labels[stage]}</dt>
            <dd className="tabular text-sm font-medium">{count}</dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-4 px-4 py-2.5">
          <dt className="text-[13px] font-medium">Total</dt>
          <dd className="tabular text-sm font-semibold">{total}</dd>
        </div>
      </dl>
    </Section>
  );
}

function isEmpty(dashboard: Dashboard): boolean {
  return [...dashboard.students, ...dashboard.leads].every((row) => row.count === 0);
}

function DashboardBody() {
  const { data: dashboard } = useSuspenseQuery(dashboardQueryOptions);
  const [branchId, setBranchId] = useState(ALL_BRANCHES);
  const branchOptions = [
    { value: ALL_BRANCHES, label: 'All branches' },
    ...dashboard.branches.map((branch) => ({ value: branch.id, label: branch.name })),
  ];

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Dashboard"
        description="How many students and enquiries are at each stage. Counts only: open a list to see names."
      />
      {isEmpty(dashboard) ? (
        <NoRecordsState
          title="No students or enquiries yet"
          description="Counts by stage and branch appear here once the first enquiry is recorded."
          action={
            <Link to="/leads/new" className={buttonVariants({ size: 'sm' })}>
              Record an enquiry
            </Link>
          }
        />
      ) : (
        <>
          <div className="mb-6 sm:w-64">
            <Select
              aria-label="Branch"
              value={branchId}
              onChange={setBranchId}
              options={branchOptions}
            />
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <StageCounts<StudentStage>
              title="Students"
              description="Every student, by stage."
              stages={STUDENT_STAGES}
              labels={STUDENT_STAGE_LABELS}
              rows={dashboard.students}
              branchId={branchId}
            />
            <StageCounts<LeadStage>
              title="Enquiries"
              description="Every lead, by stage."
              stages={LEAD_STAGES}
              labels={LEAD_STAGE_LABELS}
              rows={dashboard.leads}
              branchId={branchId}
            />
          </div>
        </>
      )}
    </Page>
  );
}
