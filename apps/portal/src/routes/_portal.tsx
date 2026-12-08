import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { PortalShell } from '@/components/portal-shell';
import { ApiError } from '@/lib/api-client';
import { meQuery } from '@/lib/me-query';

/**
 * Pages a student can open before consent stands. The rest wait for it: the
 * consultancy may not work on the file without it, and these let the student
 * read, ask and withdraw.
 */
const OPEN_WITHOUT_CONSENT: ReadonlySet<string> = new Set([
  '/consent',
  '/privacy',
  '/help',
  '/more',
]);

/**
 * Every signed-in page sits under this route. It checks the session before
 * any of them renders: no session goes to sign-in, no consent goes to
 * `/consent`.
 */
export const Route = createFileRoute('/_portal')({
  beforeLoad: async ({ context, location }) => {
    try {
      // Answered from memory while fresh, otherwise asked again: a session can end at any time.
      const me = await context.queryClient.query(meQuery);
      if (!me.consent.current && !OPEN_WITHOUT_CONSENT.has(location.pathname)) {
        // TanStack Router redirects by throwing its redirect object, not an Error.
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw redirect({ to: '/consent', replace: true });
      }
      return { me };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'unauthenticated') {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw redirect({ to: '/sign-in', replace: true });
      }
      throw error;
    }
  },
  component: PortalLayout,
});

function PortalLayout() {
  return (
    <PortalShell>
      <Outlet />
    </PortalShell>
  );
}
