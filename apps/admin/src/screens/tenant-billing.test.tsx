import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, renderApp, supportSession } from '@/test/render-app';
import {
  issuedInvoiceSummary,
  ORG_ID,
  page,
  tenantBilling,
  tenantDetail,
} from '@/test/synthetic/fixtures';

const path = `/tenants/${ORG_ID}/billing`;
const api = {
  'GET /admin/auth/session': { body: ownerSession },
  [`GET /admin/tenants/${ORG_ID}`]: { body: tenantDetail },
  [`GET /admin/tenants/${ORG_ID}/billing`]: { body: tenantBilling },
  'GET /admin/platform-invoices': { body: page([issuedInvoiceSummary]) },
};

describe('tenant billing tab', () => {
  it('shows the loading state while billing loads', async () => {
    renderApp(path, { ...api, [`GET /admin/tenants/${ORG_ID}/billing`]: NEVER });
    expect(await screen.findByLabelText('Loading billing')).toBeInTheDocument();
  });

  it('shows the plan’s display name beside its code', async () => {
    renderApp(path, api);
    const subscription = await screen.findByRole('region', { name: 'Subscription' });
    expect(subscription).toHaveTextContent('Synthetic Office');
    expect(subscription).toHaveTextContent('np-office-monthly');
  });

  it('refuses the tab to support', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: supportSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('shows the error state when billing fails', async () => {
    renderApp(path, {
      ...api,
      [`GET /admin/tenants/${ORG_ID}/billing`]: apiError(500, 'internal'),
    });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('lists the tenant’s invoices, asked for by organisation', async () => {
    const { sent } = renderApp(path, api);
    const invoices = await screen.findByRole('region', { name: 'Invoices' });
    expect(await within(invoices).findByText('AOS-2083/84-000001')).toBeInTheDocument();
    expect(invoices).toHaveTextContent('Unpaid');
    expect(sent.find((request) => request.path === '/admin/platform-invoices')?.search).toContain(
      `organisationId=${ORG_ID}`,
    );
    expect(screen.getByRole('link', { name: 'New invoice' })).toBeInTheDocument();
  });

  it('shows the empty state with the way to draft one', async () => {
    renderApp(path, { ...api, 'GET /admin/platform-invoices': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No invoices yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New invoice' })).toBeInTheDocument();
  });

  it('offers no new invoice for a tenant with no subscription', async () => {
    renderApp(path, {
      ...api,
      [`GET /admin/tenants/${ORG_ID}/billing`]: {
        body: { organisationId: ORG_ID, subscription: null },
      },
      'GET /admin/platform-invoices': { body: page([]) },
    });
    expect(await screen.findByRole('heading', { name: 'No subscription' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New invoice' })).not.toBeInTheDocument();
  });

  it('shows the subscription without a billing method or anything about card payment', async () => {
    renderApp(path, api);
    const subscription = await screen.findByRole('region', { name: 'Subscription' });
    expect(within(subscription).queryByText('Billing')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
