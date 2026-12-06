import { Crumb, Page, PageHeader } from '@aos/ui';
import { createFileRoute } from '@tanstack/react-router';
import { NoRecordsState } from '@/components/states';

export const Route = createFileRoute('/_authed/')({
  component: HomePlaceholder,
});

/** Stands in until the first real screen is built. Replace, do not extend. */
function HomePlaceholder() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  return (
    <Page crumbs={<Crumb current>Home</Crumb>}>
      <PageHeader
        title={session.organisation.name}
        description={`You are signed in as ${session.user.name}.`}
      />
      <NoRecordsState
        title="Nothing to work on yet"
        description="Screens for students and applications are added one at a time. They will appear here."
      />
    </Page>
  );
}
