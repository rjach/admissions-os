import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, HeadContent, Outlet } from '@tanstack/react-router';
import { NotFoundState } from '@/components/states';

interface RouterContext {
  /** Lets a route start loading its data before it renders. */
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: () => <NotFoundState />,
});

function RootLayout() {
  return (
    <div className="min-h-dvh">
      {/* Writes the deepest screen's title to the browser tab (each route's `head`). */}
      <HeadContent />
      <Outlet />
    </div>
  );
}
