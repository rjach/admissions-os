import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fill,
  NEVER,
  ownerSession,
  press,
  renderApp,
  supportSession,
} from '@/test/render-app';
import {
  draftInvoice,
  INVOICE_ID,
  ORG_ID,
  tenantBilling,
  tenantDetail,
} from '@/test/synthetic/fixtures';

const path = `/tenants/${ORG_ID}/invoices/new`;
const api = {
  'GET /admin/auth/session': { body: ownerSession },
  [`GET /admin/tenants/${ORG_ID}`]: { body: tenantDetail },
  [`GET /admin/tenants/${ORG_ID}/billing`]: { body: tenantBilling },
  'GET /admin/platform-vat': {
    body: { rateBasisPoints: 1300, packCode: 'np', packVersion: '0.2.0-synthetic' },
  },
};
const loaded = () => screen.findByRole('heading', { level: 1, name: 'New invoice' });

describe('draft invoice screen', () => {
  it('refuses the screen to support', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: supportSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('says a tenant with no subscription cannot be invoiced yet', async () => {
    renderApp(path, {
      ...api,
      [`GET /admin/tenants/${ORG_ID}/billing`]: {
        body: { organisationId: ORG_ID, subscription: null },
      },
    });
    expect(
      await screen.findByRole('heading', { name: 'This tenant has no subscription' }),
    ).toBeInTheDocument();
  });

  it('names the plan on the plan line by its display name', async () => {
    renderApp(path, api);
    await loaded();
    const hint = screen.getByText(/at its per-branch price/);
    expect(hint).toHaveTextContent(/^Synthetic Office at its per-branch price/);
    expect(hint).not.toHaveTextContent('np-office-monthly');
  });

  it('needs a reason and complete lines before sending', async () => {
    const { changes } = renderApp(path, api);
    await loaded();
    press('Add a line');
    press('Save draft');
    expect(await screen.findByText('Describe the line')).toBeInTheDocument();
    expect(screen.getByText(/An amount in rupees/)).toBeInTheDocument();
    expect(screen.getByText(/Write why/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('needs the plan line or a line', async () => {
    const { changes } = renderApp(path, api);
    await loaded();
    fireEvent.click(screen.getByRole('switch', { name: 'Plan line' }));
    fill('Reason', 'December invoice');
    press('Save draft');
    expect(await screen.findByText('Add the plan line or at least one line.')).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('sends lines in paisa and opens the draft', async () => {
    const { changes, router } = renderApp(path, {
      ...api,
      [`POST /admin/tenants/${ORG_ID}/platform-invoices`]: {
        body: { organisationId: ORG_ID, invoiceId: INVOICE_ID },
      },
      [`GET /admin/platform-invoices/${INVOICE_ID}`]: { body: draftInvoice },
    });
    await loaded();
    press('Add a line');
    fill('Line 1 description', 'Growth plan, pro rata');
    fill('Quantity', '2');
    fill('Unit amount', '4,500.50');
    expect(
      within(screen.getByRole('group', { name: 'Line 1' })).getByText(/9,001\.00/),
    ).toBeInTheDocument();
    fill('Reason', 'December invoice, upgrade mid-month');
    press('Save draft');
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    expect(changes()[0]?.body).toMatchObject({
      planLine: true,
      lines: [{ description: 'Growth plan, pro rata', quantity: 2, unitAmountMinor: 450_050 }],
      reason: 'December invoice, upgrade mid-month',
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/invoices/${INVOICE_ID}`));
  });

  it('shows VAT and the total of the lines as they are typed, before saving', async () => {
    const { changes } = renderApp(path, api);
    await loaded();
    press('Add a line');
    fill('Quantity', '2');
    fill('Unit amount', '4,500.50');
    const totals = screen.getByRole('region', { name: 'VAT and total' });
    expect(within(totals).getByText('VAT at 13%')).toBeInTheDocument();
    expect(within(totals).getByText(/1,170\.13/)).toBeInTheDocument();
    expect(within(totals).getByText(/10,171\.13/)).toBeInTheDocument();
    expect(within(totals).getByText(/version 0\.2\.0-synthetic/)).toBeInTheDocument();
    expect(
      within(totals).getByText(/plan line is priced when the draft is saved/),
    ).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('leaves out the plan note when there is no plan line', async () => {
    renderApp(path, api);
    await loaded();
    fireEvent.click(screen.getByRole('switch', { name: 'Plan line' }));
    const totals = screen.getByRole('region', { name: 'VAT and total' });
    expect(within(totals).queryByText(/plan line is priced/)).not.toBeInTheDocument();
  });

  it('says when the pack has no VAT rate', async () => {
    renderApp(path, {
      ...api,
      'GET /admin/platform-vat': {
        body: { rateBasisPoints: null, packCode: 'np', packVersion: '0.2.0-synthetic' },
      },
    });
    await loaded();
    expect(await screen.findByText(/VAT rate is not in the np country pack/)).toBeInTheDocument();
  });

  it('shows the loading state while the VAT rate loads', async () => {
    renderApp(path, { ...api, 'GET /admin/platform-vat': NEVER });
    await loaded();
    expect(screen.getByLabelText('Loading the VAT rate')).toBeInTheDocument();
  });

  it('still lets the draft be saved when the VAT rate cannot be read', async () => {
    renderApp(path, { ...api, 'GET /admin/platform-vat': apiError(500, 'internal') });
    await loaded();
    expect(await screen.findByText(/Could not load the VAT rate/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });
});
