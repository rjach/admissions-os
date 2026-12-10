import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate, Outlet, redirect } from '@tanstack/react-router';
import { WebShell } from '@/components/web-shell';
import { isSupportSessionEnded, sessionQueryOptions, signInAfterEnded } from '@/lib/session';

/**
 * Every screen behind sign-in sits under this route. It loads the session
 * before any of them renders and sends a person who is not signed in to the
 * sign-in screen.
 */
export const Route = createFileRoute('/_authed')({
  beforeLoad: async ({ context }) => {
    // Answered from memory while fresh, otherwise asked again: a session can
    // end at any time (expiry, deactivation, sign-out in another tab). The copy
    // held before asking says whether it was a support session that ended.
    const previous = context.queryClient.getQueryData(sessionQueryOptions.queryKey);
    const session = await context.queryClient.query(sessionQueryOptions).catch((error: unknown) => {
      // A support session that ended: the API says so even on a fresh load.
      if (isSupportSessionEnded(error)) {
        // TanStack Router redirects by throwing its redirect object, not an Error.
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw redirect({ ...signInAfterEnded(previous, error), replace: true });
      }
      throw error;
    });
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (!session) throw redirect({ ...signInAfterEnded(previous), replace: true });
    return { session };
  },
  component: AuthedLayout,
});

function AuthedLayout() {
  const loaded = Route.useRouteContext({ select: (context) => context.session });
  // The shell follows the session query, not only the copy `beforeLoad` took: a
  // support decision, a suspension or a role change shows as soon as the session
  // is read again, without a navigation.
  const { data: current, error } = useQuery(sessionQueryOptions);
  // Read again and gone: the session ended while this screen was open.
  if (current === null || isSupportSessionEnded(error)) {
    return <Navigate {...signInAfterEnded(loaded, error)} replace />;
  }
  const session = current ?? loaded;
  return (
    <WebShell session={session}>
      <Outlet />
    </WebShell>
  );
}
