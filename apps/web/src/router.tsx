import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { ErrorState, NotFoundState } from '@/components/states';
import { createQueryClient } from '@/lib/query-client';
import { routeTree } from './routeTree.gen';

/**
 * Builds the query client and the router together, because each needs the
 * other: routes load data through the client, and a read refused for an ended
 * session sends the person back to sign-in.
 *
 * @param history - Memory history in tests; the browser's history otherwise
 * @returns The query client and the router
 */
export function createApp(history?: RouterHistory) {
  const queryClient = createQueryClient({
    onUnauthenticated: () => {
      // Leave first, then forget: clearing while the screen is still mounted
      // would make it refetch with no session.
      void router.navigate({ to: '/sign-in' }).then(() => queryClient.clear());
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    ...(history ? { history } : {}),
    // Start loading a screen's code and data when the pointer reaches its link,
    // so it is usually ready by the time the click lands.
    defaultPreload: 'intent',
    // Freshness is decided by TanStack Query alone; the router must not cache a second copy.
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    defaultNotFoundComponent: NotFoundState,
    defaultErrorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  });

  return { queryClient, router };
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createApp>['router'];
  }
}
