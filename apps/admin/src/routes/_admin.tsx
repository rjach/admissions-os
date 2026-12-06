import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { AdminShell } from '@/components/admin-shell';
import { sessionQuery } from '@/lib/session-query';
import { ApiError } from '@/lib/api-client';

/** Every signed-in screen. No admin session, no screen: straight to sign-in. */
export const Route = createFileRoute('/_admin')({
  beforeLoad: async ({ context }) => {
    try {
      return { session: await context.queryClient.query({ ...sessionQuery, staleTime: 'static' }) };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'unauthenticated') {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's redirect is thrown by design
        throw redirect({ to: '/sign-in' });
      }
      throw error;
    }
  },
  component: AdminLayout,
});

function AdminLayout() {
  const { session } = Route.useRouteContext();
  return (
    <AdminShell session={session}>
      <Outlet />
    </AdminShell>
  );
}
