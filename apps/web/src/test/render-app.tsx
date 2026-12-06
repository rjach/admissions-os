import { UiRoot } from '@aos/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { createApp } from '@/router';

/**
 * Renders the whole app, with its real routes and guards, at a path.
 *
 * @param path - Where the app starts, including any fragment
 * @returns The router and query client, to read the location and the cache
 */
export function renderApp(path: string) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const { router, queryClient } = createApp(history);
  // Retries are tested in query-client.test.ts; here they only slow the error states down.
  queryClient.setDefaultOptions({
    ...queryClient.getDefaultOptions(),
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <UiRoot>
        <RouterProvider router={router} />
      </UiRoot>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}
