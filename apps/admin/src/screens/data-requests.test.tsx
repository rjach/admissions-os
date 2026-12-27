import { chooseSegment } from '@aos/ui/test';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, financeSession, NEVER, renderApp, supportSession } from '@/test/render-app';
import { dataRequest, ORG_ID, page } from '@/test/synthetic/fixtures';

const path = '/data-requests';
const api = {
  'GET /admin/auth/session': { body: supportSession },
  'GET /admin/organisation-data-requests': { body: page([dataRequest]) },
};

describe('data requests screen', () => {
  it('shows the loading state while requests load', async () => {
    renderApp(path, { ...api, 'GET /admin/organisation-data-requests': NEVER });
    expect(await screen.findByLabelText('Loading data requests')).toBeInTheDocument();
  });

  it('shows the error state', async () => {
    renderApp(path, {
      ...api,
      'GET /admin/organisation-data-requests': apiError(500, 'internal'),
    });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('refuses the screen to finance', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: financeSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    renderApp(path, { ...api, 'GET /admin/organisation-data-requests': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No data requests' })).toBeInTheDocument();
  });

  it('lists kind, status, dates and overdue, read only', async () => {
    renderApp(path, api);
    const tenant = await screen.findByRole('link', { name: 'Synthetic Consultancy' });
    expect(tenant).toHaveAttribute('href', `/tenants/${ORG_ID}`);
    expect(screen.getByText(/Deletion · asked 1 Nov 2026 · due 1 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Requested')).toBeInTheDocument();
    expect(screen.getByText(/retention service, which is not built yet/)).toBeInTheDocument();
    expect(
      screen.getByText(/due 30 days after they ask. The 30 days are our own commitment/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /delete|complete|approve/i }),
    ).not.toBeInTheDocument();
  });

  it('filters by kind through the API', async () => {
    const { sent } = renderApp(path, api);
    await screen.findByRole('link', { name: 'Synthetic Consultancy' });
    chooseSegment('Full export');
    await waitFor(() =>
      expect(sent.some((request) => request.search === '?kind=export')).toBe(true),
    );
  });
});
