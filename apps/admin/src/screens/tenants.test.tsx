import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fill, NEVER, ownerSession, renderApp, supportSession } from '@/test/render-app';
import { page, tenantSummary } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };

describe('tenants screen', () => {
  it('sends a visitor with no admin session to sign-in', async () => {
    const { router } = renderApp('/tenants', {
      'GET /admin/auth/session': apiError(401, 'unauthenticated'),
    });
    expect(
      await screen.findByRole('heading', { name: 'Sign in to the admin portal' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('shows a skeleton while tenants load', async () => {
    renderApp('/tenants', { ...signedIn, 'GET /admin/tenants': NEVER });
    expect(await screen.findByLabelText('Loading tenants')).toBeInTheDocument();
  });

  it('shows the empty state with the create action', async () => {
    renderApp('/tenants', { ...signedIn, 'GET /admin/tenants': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No tenants yet' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create tenant' }).length).toBeGreaterThan(0);
  });

  it('shows the error state with the support reference', async () => {
    renderApp('/tenants', { ...signedIn, 'GET /admin/tenants': apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('lists tenants with plan, status and counts', async () => {
    renderApp('/tenants', { ...signedIn, 'GET /admin/tenants': { body: page([tenantSummary]) } });
    const row = await screen.findByRole('link', { name: /Synthetic Consultancy/ });
    expect(row).toHaveTextContent('1 branches · 3 active members');
    expect(row).toHaveTextContent('np-office-monthly');
    expect(row).toHaveTextContent('Pilot');
  });

  it('searches by name', async () => {
    const { sent } = renderApp('/tenants', {
      ...signedIn,
      'GET /admin/tenants': (request) => ({
        body: page(request.search.includes('search=') ? [] : [tenantSummary]),
      }),
    });
    await screen.findByRole('link', { name: /Synthetic Consultancy/ });
    fill('Search by name', 'Nobody');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(
      await screen.findByRole('heading', { name: 'No tenant has that name' }),
    ).toBeInTheDocument();
    expect(sent.some((request) => request.search === '?search=Nobody')).toBe(true);
  });

  it('hides the create action from a role that cannot create tenants', async () => {
    renderApp('/tenants', {
      'GET /admin/auth/session': { body: supportSession },
      'GET /admin/tenants': { body: page([tenantSummary]) },
    });
    await screen.findByRole('link', { name: /Synthetic Consultancy/ });
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Create tenant' })).not.toBeInTheDocument();
    });
  });
});
