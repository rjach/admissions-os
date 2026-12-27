import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ownerSession, renderApp } from '@/test/render-app';
import { page } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };

/** The parts of a route this test reads; the router types its table of routes loosely. */
interface RouteShape {
  id: string;
  children?: unknown;
  options: { component?: unknown; head?: unknown };
}

describe('browser tab titles', () => {
  it('gives every screen a title of its own', () => {
    const { router } = renderApp('/sign-in', {});
    const untitled = (Object.values(router.routesById) as RouteShape[])
      // A route without a component only redirects, so it never shows a title.
      .filter((route) => !route.children && route.options.component !== undefined)
      .filter((route) => route.options.head === undefined)
      .map((route) => route.id);
    expect(untitled).toEqual([]);
  });

  it('names the screen and says it is the admin portal', async () => {
    renderApp('/tenants', { ...signedIn, 'GET /admin/tenants': { body: page([]) } });
    await screen.findByRole('heading', { name: 'No tenants yet' });
    await waitFor(() => expect(document.title).toBe('Tenants · Admin · Admissions OS'));
  });
});
