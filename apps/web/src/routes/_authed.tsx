import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { sessionQueryOptions } from '@/lib/session';

/**
 * Every screen behind sign-in sits under this route. It loads the session
 * before any of them renders and sends a person who is not signed in to the
 * sign-in screen.
 */
export const Route = createFileRoute('/_authed')({
  beforeLoad: async ({ context }) => {
    // Answered from memory while fresh, otherwise asked again: a session can
    // end at any time (expiry, deactivation, sign-out in another tab).
    const session = await context.queryClient.query(sessionQueryOptions);
    // TanStack Router redirects by throwing its redirect object, not an Error.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (!session) throw redirect({ to: '/sign-in', replace: true });
    return { session };
  },
  component: AuthedLayout,
});

function AuthedLayout() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  return (
    <AppShell session={session}>
      <Outlet />
    </AppShell>
  );
}
