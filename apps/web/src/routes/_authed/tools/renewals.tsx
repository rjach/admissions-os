import { can } from '@aos/shared';
import { Page, PageHeader, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { PageNoAccess } from '@/components/page-states';
import { ShowMore } from '@/components/record-list';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { officesQueryOptions } from '@/lib/compliance-api';

export const Route = createFileRoute('/_authed/tools/renewals')({ component: RenewalsScreen });

function daysUntil(date: string): number {
  const target = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.ceil((target - start) / 86_400_000);
}

function Countdown({ label, date }: { label: string; date: string | null }) {
  if (!date) return <p className="text-sm">{label}: no expiry date recorded.</p>;
  const days = daysUntil(date);
  return (
    <p className="text-sm">
      {label}: {date} ·{' '}
      {days < 0 ? `${-days} days overdue` : days === 0 ? 'due today' : `${days} days left`}
    </p>
  );
}

function RenewalsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const allowed = can(role, 'tool.read') && can(role, 'compliance.read');
  const offices = useInfiniteQuery({ ...officesQueryOptions, enabled: allowed });
  const crumbs = toolCrumbs('Licence renewals');
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  const items = offices.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Licence renewals"
        description="Days until each office licence or bank guarantee expires, based on dates recorded in Compliance."
      />
      {offices.isError && (
        <p>
          Could not load offices. <button onClick={() => void offices.refetch()}>Try again</button>
        </p>
      )}
      {offices.isLoading && <p>Loading offices…</p>}
      {!offices.isLoading && !offices.isError && items.length === 0 && (
        <p>No office records found.</p>
      )}
      <div className="grid gap-4">
        {items.map((item) => (
          <Section key={item.branch.id} title={item.branch.name}>
            <div className="grid gap-2 p-5">
              <Countdown label="Licence" date={item.licence?.expiresOn ?? null} />
              <Countdown label="Deposit or guarantee" date={item.deposit?.expiresOn ?? null} />
            </div>
          </Section>
        ))}
      </div>
      <ShowMore {...offices} failedText="Could not load more offices. Try again." />
    </Page>
  );
}
