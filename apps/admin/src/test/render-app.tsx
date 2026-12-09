import { UiRoot } from '@aos/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { routeTree } from '@/routeTree.gen';

/**
 * Renders the real admin app (routes, loaders, session guard, screens) at a
 * path, against a scripted API. Every fixture here is synthetic.
 */

export interface Reply {
  status?: number;
  body?: unknown;
}

export interface SentRequest {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

/** A reply, or a function of the request. Keyed "GET /admin/tenants" (path under /api, no query). */
export type Api = Record<string, Reply | ((request: SentRequest) => Reply | Promise<Reply>)>;

/** A request that never answers, to hold a screen in its loading state. */
export const NEVER: () => Promise<Reply> = () => new Promise<Reply>(() => undefined);

export const apiError = (
  status: number,
  code: string,
  options: { message?: string; issues?: { path: string; message: string }[] } = {},
): Reply => ({
  status,
  body: {
    error: {
      code,
      message: options.message ?? 'Synthetic error',
      requestId: 'req-synthetic-1',
      ...(options.issues ? { issues: options.issues } : {}),
    },
  },
});

export const ownerSession = {
  staff: {
    id: 'a00000000000000000000001',
    name: 'Synthetic Owner',
    email: 'owner@synthetic.invalid',
    roles: ['platform_owner'],
  },
};

export const supportSession = {
  staff: { ...ownerSession.staff, roles: ['support'] },
};

export const financeSession = {
  staff: { ...ownerSession.staff, roles: ['finance'] },
};

function stubFetch(api: Api, sent: SentRequest[]) {
  const fetchStub = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://admin.test');
    const request: SentRequest = {
      method: init.method ?? 'GET',
      path: url.pathname.replace(/^\/api/, ''),
      search: url.search,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    sent.push(request);
    const entry = api[`${request.method} ${request.path}`];
    const reply: Reply = !entry
      ? apiError(404, 'not_found')
      : typeof entry === 'function'
        ? await entry(request)
        : entry;
    const status = reply.status ?? 200;
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchStub);
}

/**
 * @param path - The address to open, for example `/tenants`
 * @param api - Replies by method and path. Unlisted requests get not_found.
 * @returns The requests the app sent, in order, and the router
 */
export function renderApp(path: string, api: Api) {
  const sent: SentRequest[] = [];
  stubFetch(api, sent);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <UiRoot>
        <RouterProvider router={router} />
      </UiRoot>
    </QueryClientProvider>,
  );
  return { sent, router, changes: () => sent.filter((request) => request.method !== 'GET') };
}

/** Types into the field with this accessible label. */
export function fill(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

export function press(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}
