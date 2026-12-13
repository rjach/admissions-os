import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMemoryHistory } from '@tanstack/react-router';
import { EMPTY_TODAY, fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { createApp } from '@/router';
import { LOOKUPS, NO_CHECKLIST, page, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

/** The parts of a route this test reads; the router types its table of routes loosely. */
interface RouteShape {
  id: string;
  children?: unknown;
  options: { component?: unknown; head?: unknown };
}

describe('browser tab titles', () => {
  it('gives every screen a title of its own', () => {
    const { router } = createApp(createMemoryHistory({ initialEntries: ['/'] }));
    const untitled = (Object.values(router.routesById) as RouteShape[])
      // A route without a component only redirects, so it never shows a title.
      .filter((route) => !route.children && route.options.component !== undefined)
      .filter((route) => route.options.head === undefined)
      .map((route) => route.id);
    expect(untitled).toEqual([]);
  });

  it('names the screen and changes when the person moves to another', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      ...LOOKUPS,
      'GET /today': ok(EMPTY_TODAY),
      'GET /tasks?state=open': page([]),
    });
    const { router } = renderApp('/today');
    await waitFor(() => expect(document.title).toBe('Today · Admissions OS'));
    await router.navigate({ to: '/tasks' });
    await waitFor(() => expect(document.title).toBe('Tasks · Admissions OS'));
  });

  it('names a student tab by the record type, never by the student’s name', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      ...LOOKUPS,
      [`GET /students/${STUDENT_ID}`]: ok(STUDENT),
      [`GET /students/${STUDENT_ID}/agreements`]: page([]),
      [`GET /students/${STUDENT_ID}/checklist`]: ok(NO_CHECKLIST),
    });
    renderApp(`/students/${STUDENT_ID}/documents`);
    await screen.findByRole('heading', { name: 'No checklist yet' });
    expect(document.title).toBe('Documents · Student · Admissions OS');
    expect(document.title).not.toContain(STUDENT.fullName);
  });
});
