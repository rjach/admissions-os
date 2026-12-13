import { chooseOption, chooseSegment } from '@aos/ui/test';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, financeSession, NEVER, renderApp, supportSession } from '@/test/render-app';
import { issuedInvoiceSummary, page } from '@/test/synthetic/fixtures';

const api = {
  'GET /admin/auth/session': { body: financeSession },
  'GET /admin/platform-invoices': { body: page([issuedInvoiceSummary]) },
};

describe('invoices screen', () => {
  it('gives a draft’s period in the date format the invoice prints', async () => {
    const draft = { ...issuedInvoiceSummary, status: 'draft', number: null, issuedAt: null };
    renderApp('/invoices', { ...api, 'GET /admin/platform-invoices': { body: page([draft]) } });
    expect(await screen.findByText(/Period 1 Dec 2026 to 31 Dec 2026/)).toBeInTheDocument();
  });

  it('shows the loading state while invoices load', async () => {
    renderApp('/invoices', { ...api, 'GET /admin/platform-invoices': NEVER });
    expect(await screen.findByLabelText('Loading invoices')).toBeInTheDocument();
  });

  it('shows the error state with the support reference', async () => {
    renderApp('/invoices', { ...api, 'GET /admin/platform-invoices': apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('refuses the screen to support', async () => {
    renderApp('/invoices', { ...api, 'GET /admin/auth/session': { body: supportSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('lists invoices with organisation, total and status, linking to each', async () => {
    renderApp('/invoices', api);
    const link = await screen.findByRole('link', { name: /AOS-2083\/84-000001/ });
    expect(link).toHaveAttribute('href', `/invoices/${issuedInvoiceSummary.id}`);
    expect(link).toHaveTextContent('Synthetic Consultancy');
    expect(link).toHaveTextContent('13,560.00');
    expect(link).toHaveTextContent('Unpaid');
  });

  it('shows the empty state', async () => {
    renderApp('/invoices', { ...api, 'GET /admin/platform-invoices': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No invoices yet' })).toBeInTheDocument();
  });

  it('filters by status through the API', async () => {
    const { sent } = renderApp('/invoices', api);
    await screen.findByRole('link', { name: /AOS-2083\/84-000001/ });
    chooseSegment('Draft');
    await waitFor(() =>
      expect(sent.some((request) => request.search === '?status=draft')).toBe(true),
    );
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('filters by payment state through the API', async () => {
    const { sent } = renderApp('/invoices', api);
    await screen.findByRole('link', { name: /AOS-2083\/84-000001/ });
    await chooseOption(screen.getByRole('combobox', { name: 'Filter by payment state' }), 'Unpaid');
    await waitFor(() =>
      expect(sent.some((request) => request.search === '?paymentStatus=unpaid')).toBe(true),
    );
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('clears the payment state when a draft is chosen, which has none', async () => {
    const { sent } = renderApp('/invoices', api);
    await screen.findByRole('link', { name: /AOS-2083\/84-000001/ });
    await chooseOption(screen.getByRole('combobox', { name: 'Filter by payment state' }), 'Paid');
    await waitFor(() =>
      expect(sent.some((request) => request.search === '?paymentStatus=paid')).toBe(true),
    );
    chooseSegment('Draft');
    await waitFor(() =>
      expect(sent.some((request) => request.search === '?status=draft')).toBe(true),
    );
    expect(sent.some((request) => request.search.includes('status=draft&paymentStatus'))).toBe(
      false,
    );
  });
});
