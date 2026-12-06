import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, renderApp, supportSession } from '@/test/render-app';
import { ORG_ID, tenantDetail } from '@/test/synthetic/fixtures';

const path = `/tenants/${ORG_ID}`;
const detailKey = `GET /admin/tenants/${ORG_ID}`;
const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };

describe('tenant detail screen', () => {
  it('shows a skeleton while the tenant loads', async () => {
    renderApp(path, { ...signedIn, [detailKey]: NEVER });
    expect(await screen.findByLabelText('Loading tenant')).toBeInTheDocument();
  });

  it('shows not found for a tenant that does not exist', async () => {
    renderApp(path, { ...signedIn, [detailKey]: apiError(404, 'not_found') });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('shows the error state with the support reference', async () => {
    renderApp(path, { ...signedIn, [detailKey]: apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('shows the owner contact, plan, branches and plan history', async () => {
    renderApp(path, { ...signedIn, [detailKey]: { body: tenantDetail } });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' }),
    ).toBeInTheDocument();
    const owner = screen.getByRole('region', { name: 'Owner contact' });
    expect(owner).toHaveTextContent('owner@synthetic.invalid');
    expect(screen.getByRole('region', { name: 'Plan' })).toHaveTextContent('np-office-monthly');
    expect(screen.getByRole('region', { name: 'Branches (1)' })).toHaveTextContent('Main branch');
    expect(screen.getByRole('region', { name: 'Plan history' })).toHaveTextContent(
      'Signed pilot agreement',
    );
    expect(
      within(screen.getByRole('region', { name: 'Feature flags for this tenant' })).getByText(
        'No tenant flags. Global flags apply.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change plan or price' })).toBeInTheDocument();
  });

  it('hides the plan action from a role that cannot change plans', async () => {
    renderApp(path, {
      'GET /admin/auth/session': { body: supportSession },
      [detailKey]: { body: tenantDetail },
    });
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' });
    expect(screen.queryByRole('link', { name: 'Change plan or price' })).not.toBeInTheDocument();
  });
});
