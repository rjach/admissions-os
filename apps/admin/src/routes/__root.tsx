import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, HeadContent, Outlet } from '@tanstack/react-router';
import { LazyNotFoundState } from '@/components/lazy-states';

interface RouterContext {
  /** Lets a route start loading its data before it renders. */
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: LazyNotFoundState,
});

function RootLayout() {
  return (
    <>
      {/* Writes the deepest screen's title to the browser tab (each route's `head`). */}
      <HeadContent />
      <Outlet />
    </>
  );
}
