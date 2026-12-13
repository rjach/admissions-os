import { can } from '@aos/shared';
import { buttonVariants, Page, PageHeader, Section, Skeleton } from '@aos/ui';
import { useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { ShowMore } from '@/components/record-list';
import { NoRecordsState } from '@/components/states';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { officesQueryOptions } from '@/lib/compliance-api';
import { pageHead } from '@/lib/page-title';

const crumbs = toolCrumbs('Licence renewals');
const SKELETON_OFFICES = 2;
const MILLISECONDS_PER_DAY = 86_400_000;

function canSeeRenewals(role: Parameters<typeof can>[0]): boolean {
  return can(role, 'tool.read') && can(role, 'compliance.read');
}

/** `/tools/renewals`: days until each office's licence and deposit expire, from the dates in Compliance. */
export const Route = createFileRoute('/_authed/tools/renewals')({
  head: () => pageHead('Licence renewals', 'Tools'),
  loader: async ({ context }) => {
    if (!canSeeRenewals(context.session.role)) return;
    await context.queryClient.infiniteQuery(officesQueryOptions);
  },
  pendingComponent: RenewalsSkeleton,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="narrow" />,
  component: RenewalsScreen,
});

function RenewalsSkeleton() {
  return (
    <Page crumbs={crumbs} width="narrow">
      <HeaderSkeleton />
      <div className="grid gap-4" role="status" aria-label="Loading licence renewals">
        {Array.from({ length: SKELETON_OFFICES }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-lg" />
        ))}
      </div>
    </Page>
  );
}

function daysUntil(date: string): number {
  const target = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.ceil((target - start) / MILLISECONDS_PER_DAY);
}

function Countdown({ label, date }: { label: string; date: string | null }) {
  if (!date) return <p className="text-sm">{label}: no expiry date recorded.</p>;
  const days = daysUntil(date);
  return (
    <p className="tabular text-sm">
      {label}: {date} ·{' '}
      {days < 0 ? `${-days} days overdue` : days === 0 ? 'due today' : `${days} days left`}
    </p>
  );
}

function RenewalsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!canSeeRenewals(role)) return <PageNoAccess crumbs={crumbs} />;
  return <RenewalsBody />;
}

function RenewalsBody() {
  const offices = useSuspenseInfiniteQuery(officesQueryOptions);
  const items = offices.data.pages.flatMap((page) => page.items);
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Licence renewals"
        description="Days until each office licence or bank guarantee expires, based on dates recorded in Compliance."
      />
      <div className="grid gap-4">
        {items.length === 0 ? (
          <NoRecordsState
            title="No open offices"
            description="Renewal dates are kept per office. Add your offices under Settings, Branches, then record their licences in Compliance."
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
          items.map((item) => (
            <Section key={item.branch.id} title={item.branch.name}>
              <div className="grid gap-2 p-5">
                <Countdown label="Licence" date={item.licence?.expiresOn ?? null} />
                <Countdown label="Deposit or guarantee" date={item.deposit?.expiresOn ?? null} />
              </div>
            </Section>
          ))
        )}
        <ShowMore {...offices} failedText="Could not load more offices. Try again." />
      </div>
    </Page>
  );
}
