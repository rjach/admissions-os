import { UiRoot } from '@aos/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LazyErrorState, LazyNotFoundState } from '@/components/lazy-states';
import { createQueryClient } from '@/lib/query-client';
import { routeTree } from './routeTree.gen';
import '@aos/ui/fonts';
import './styles/app.css';

const queryClient = createQueryClient();

const router = createRouter({
  routeTree,
  context: { queryClient },
  // Start loading a screen's code and data when the pointer reaches its link,
  // so it is usually ready by the time the click lands.
  defaultPreload: 'intent',
  // Freshness is decided by TanStack Query alone; the router must not cache a second copy.
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  defaultNotFoundComponent: LazyNotFoundState,
  defaultErrorComponent: ({ error, reset }) => <LazyErrorState error={error} onRetry={reset} />,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('The #root element is missing from index.html');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <UiRoot>
        <RouterProvider router={router} />
      </UiRoot>
    </QueryClientProvider>
  </StrictMode>,
);
