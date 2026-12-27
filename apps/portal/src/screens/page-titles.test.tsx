import { screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { createApp } from '@/router';
import { ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import { syntheticHome } from '@/test/synthetic/portal';

/** The parts of a route this test reads; the router types its table of routes loosely. */
interface RouteShape {
  id: string;
  children?: unknown;
  options: { component?: unknown; head?: unknown };
}

describe('browser tab titles', () => {
  it('gives every page a title of its own', () => {
    const { router } = createApp(createMemoryHistory({ initialEntries: ['/home'] }));
    const untitled = (Object.values(router.routesById) as RouteShape[])
      // A route without a component only redirects, so it never shows a title.
      .filter((route) => !route.children && route.options.component !== undefined)
      .filter((route) => route.options.head === undefined)
      .map((route) => route.id);
    expect(untitled).toEqual([]);
  });

  it('names the page, never the student, so a shared phone shows nothing personal', async () => {
    signedIn({ 'GET /portal/home': ok(syntheticHome) });
    renderApp('/home');
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(document.title).toBe('Home · Student portal'));
    expect(document.title).not.toContain('Synthetic');
  });
});
