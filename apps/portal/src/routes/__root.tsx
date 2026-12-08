import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router';
import { LazyNotFoundState } from '@/components/lazy-states';

interface RouterContext {
  /** Lets a page start loading its data before it renders. */
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: LazyNotFoundState,
});
