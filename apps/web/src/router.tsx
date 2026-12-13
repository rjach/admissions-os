import { toast } from '@aos/ui';
import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { ErrorState, NotFoundState } from '@/components/states';
import { createQueryClient } from '@/lib/query-client';
import { restrictionSentence } from '@/lib/restricted-errors';
import { sessionKeys, sessionQueryOptions, signInAfterEnded } from '@/lib/session';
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
    onUnauthenticated: (refusal) => {
      // Read who was signed in before forgetting: support staff return to the
      // support sign-in. Leave first, then forget: clearing while the screen is
      // still mounted would make it refetch with no session.
      const previous = queryClient.getQueryData(sessionQueryOptions.queryKey);
      void router.navigate(signInAfterEnded(previous, refusal)).then(() => queryClient.clear());
    },
    onRestricted: (code) => {
      // One toast per kind, however many changes were refused: the id replaces the last one.
      toast.error(restrictionSentence(code), { id: code });
      // A suspension can land while the app is open: read the session again so the banner shows.
      if (code === 'organisation_suspended') {
        void queryClient.invalidateQueries({ queryKey: sessionKeys.current() });
      }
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
    defaultNotFoundComponent: () => <NotFoundState />,
    defaultErrorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  });

  return { queryClient, router };
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createApp>['router'];
  }
}
