import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fill, ownerSession, press, renderApp, supportSession } from '@/test/render-app';
import {
  dodoTenantBilling,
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
};
const loaded = () => screen.findByRole('heading', { level: 1, name: 'New invoice' });

describe('draft invoice screen', () => {
  it('refuses the screen to support', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: supportSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('says a Dodo tenant is not billed by NPR invoice', async () => {
    renderApp(path, {
      ...api,
      [`GET /admin/tenants/${ORG_ID}/billing`]: { body: dodoTenantBilling },
    });
    expect(
      await screen.findByRole('heading', { name: 'This tenant is not billed by NPR invoice' }),
    ).toBeInTheDocument();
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
    expect(screen.getByText(/9,001\.00/)).toBeInTheDocument();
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
});
