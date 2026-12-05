import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router';
import { NotFoundState } from '@/components/states';

interface RouterContext {
  /** Lets a route start loading its data before it renders. */
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundState,
});

function RootLayout() {
  return (
    <main className="min-h-dvh">
      <Outlet />
    </main>
  );
}
