import { can } from '@aos/shared';
import { buttonVariants, Crumb, Page, PageHeader } from '@aos/ui';
import { useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { OfficesSkeleton } from '@/components/compliance/compliance-skeletons';
import { DepositRequirement } from '@/components/compliance/deposit-requirement';
import { OfficeCard } from '@/components/compliance/office-card';
import { PageError, PageNoAccess } from '@/components/page-states';
import { ShowMore } from '@/components/record-list';
import { NoRecordsState } from '@/components/states';
import { depositRequirementQueryOptions, officesQueryOptions } from '@/lib/compliance-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb current>Licences</Crumb>
  </>
);

/** `/compliance/licences`: each office's licence and security deposit, with history and files. */
export const Route = createFileRoute('/_authed/compliance/licences')({
  head: () => pageHead('Licences and deposits', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'compliance.read')) return;
    void context.queryClient.query(depositRequirementQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.infiniteQuery(officesQueryOptions);
  },
  pendingComponent: () => <OfficesSkeleton crumbs={crumbs} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: LicencesScreen,
});

function LicencesScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'compliance.read')) return <PageNoAccess crumbs={crumbs} />;
  return <LicencesBody canManage={can(role, 'licence.manage')} />;
}

function LicencesBody({ canManage }: { canManage: boolean }) {
  const offices = useSuspenseInfiniteQuery(officesQueryOptions);
  const items = offices.data.pages.flatMap((page) => page.items);
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Licences and deposits"
        description={
          canManage
            ? 'Record each office’s licence and security deposit as written on the papers, and keep the files with them. Renewal reminders reach you 90, 60 and 30 days before a licence expires.'
            : 'Each office’s licence and security deposit as the owner recorded them. The owner records and corrects them.'
        }
      />
      <div className="grid gap-8">
        <DepositRequirement />
        {items.length === 0 ? (
          <NoRecordsState
            title="No open offices"
            description="Licences and deposits are kept per office. Add your offices under Settings, Branches."
            action={
              <Link
                to="/settings/branches"
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                Open branches
              </Link>
            }
          />
        ) : (
          items.map((office) => (
            <OfficeCard key={office.branch.id} office={office} canManage={canManage} />
          ))
        )}
        <ShowMore {...offices} failedText="Could not load more offices. Try again." />
      </div>
    </Page>
  );
}
