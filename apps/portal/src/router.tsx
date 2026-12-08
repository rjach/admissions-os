import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { LazyErrorState, LazyNotFoundState } from '@/components/lazy-states';
import { createQueryClient } from '@/lib/query-client';
import { routeTree } from './routeTree.gen';

/**
 * Builds the query client and the router together, because each needs the
 * other: pages load data through the client, and a read refused because the
 * session ended (30 minutes idle on the API) sends the student to sign in.
 *
 * @param history - Memory history in tests; the browser's history otherwise
 * @returns The query client and the router
 */
export function createApp(history?: RouterHistory) {
  const queryClient = createQueryClient({
    onUnauthenticated: () => {
      // Leave first, then forget: clearing while the page is still mounted would
      // make it ask again with no session. Forgetting matters on a shared phone.
      void router
        .navigate({ to: '/sign-in', search: { ended: true }, replace: true })
        .then(() => queryClient.clear());
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    ...(history ? { history } : {}),
    // Start loading a page's code and data when a finger or pointer reaches its link.
    defaultPreload: 'intent',
    // Freshness is decided by TanStack Query alone; the router must not cache a second copy.
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    defaultNotFoundComponent: LazyNotFoundState,
    defaultErrorComponent: ({ error, reset }) => <LazyErrorState error={error} onRetry={reset} />,
  });

  return { queryClient, router };
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createApp>['router'];
  }
}
