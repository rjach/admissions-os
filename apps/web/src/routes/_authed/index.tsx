import { createFileRoute } from '@tanstack/react-router';
import { NoRecordsState } from '@/components/states';

export const Route = createFileRoute('/_authed/')({
  component: HomePlaceholder,
});

/** Stands in until the first real screen is built. Replace, do not extend. */
function HomePlaceholder() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold">{session.organisation.name}</h1>
      <p className="text-muted-foreground mt-1 text-sm">
        You are signed in as {session.user.name}.
      </p>
      <NoRecordsState
        title="Nothing to work on yet"
        description="Screens for students and applications are added one at a time. They will appear here."
      />
    </div>
  );
}
