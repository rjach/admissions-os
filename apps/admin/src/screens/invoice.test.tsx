import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  apiError,
  fill,
  NEVER,
  ownerSession,
  press,
  renderApp,
  supportSession,
} from '@/test/render-app';
import { draftInvoice, INVOICE_ID, ORG_ID, issuedInvoice } from '@/test/synthetic/fixtures';

const path = `/invoices/${INVOICE_ID}`;
const detailKey = `GET /admin/platform-invoices/${INVOICE_ID}`;
const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };
const loaded = (name: string) => screen.findByRole('heading', { level: 1, name });
const changeResult = { body: { organisationId: ORG_ID, invoiceId: INVOICE_ID } };

describe('invoice screen', () => {
  it('shows the loading state while the invoice loads', async () => {
    renderApp(path, { ...signedIn, [detailKey]: NEVER });
    expect(await screen.findByLabelText('Loading invoice')).toBeInTheDocument();
  });

  it('shows not found for an invoice that does not exist', async () => {
    renderApp(path, { ...signedIn, [detailKey]: apiError(404, 'not_found') });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('refuses the screen to support', async () => {
    renderApp(path, {
      'GET /admin/auth/session': { body: supportSession },
      [detailKey]: { body: issuedInvoice },
    });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('marks a draft as not an invoice and offers issue and discard only', async () => {
    renderApp(path, { ...signedIn, [detailKey]: { body: draftInvoice } });
    await loaded('Draft invoice');
    expect(screen.getByRole('note')).toHaveTextContent('Not an invoice until it is issued');
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard draft' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
  });

  it('shows the VAT the API worked out', async () => {
    renderApp(path, { ...signedIn, [detailKey]: { body: draftInvoice } });
    await loaded('Draft invoice');
    const lines = screen.getByRole('table', { name: 'Lines on this invoice' });
    const totals = screen.getByRole('group', { name: 'Totals' });
    expect(within(totals).getByText('VAT at 13%')).toBeInTheDocument();
    expect(lines).toHaveTextContent('1,560.00');
  });

  it('issues a draft with a reason', async () => {
    const { changes } = renderApp(path, {
      ...signedIn,
      [detailKey]: { body: draftInvoice },
      [`POST /admin/platform-invoices/${INVOICE_ID}/issue`]: changeResult,
    });
    await loaded('Draft invoice');
    press('Issue invoice');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('next invoice number');
    fill('Reason', 'Checked against the plan');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    expect(await screen.findByText('Invoice issued')).toBeInTheDocument();
    expect(changes()[0]).toMatchObject({
      path: `/admin/platform-invoices/${INVOICE_ID}/issue`,
      body: { reason: 'Checked against the plan' },
    });
  });

  it('shows why issuing was refused', async () => {
    renderApp(path, {
      ...signedIn,
      [detailKey]: { body: draftInvoice },
      [`POST /admin/platform-invoices/${INVOICE_ID}/issue`]: apiError(409, 'conflict', {
        message: 'There is no current fiscal year. Start one first',
      }),
    });
    await loaded('Draft invoice');
    press('Issue invoice');
    const dialog = await screen.findByRole('alertdialog');
    fill('Reason', 'Checked against the plan');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    expect(await within(dialog).findByText(/no current fiscal year/)).toBeInTheDocument();
  });

  it('says plainly that invoicing is off until the accountant approves the format', async () => {
    renderApp(path, {
      ...signedIn,
      [detailKey]: { body: draftInvoice },
      [`POST /admin/platform-invoices/${INVOICE_ID}/issue`]: apiError(
        503,
        'platform_invoicing_not_approved',
      ),
    });
    await loaded('Draft invoice');
    press('Issue invoice');
    const dialog = await screen.findByRole('alertdialog');
    fill('Reason', 'Checked against the plan');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    expect(
      await within(dialog).findByText(
        'Invoicing is off until our accountant has approved the invoice format.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('Synthetic error')).not.toBeInTheDocument();
  });

  it('warns on the draft and before Issue when the buyer has no PAN or VAT number', async () => {
    renderApp(path, {
      ...signedIn,
      [detailKey]: { body: { ...draftInvoice, issueWarnings: ['buyer_vat_number_missing'] } },
    });
    await loaded('Draft invoice');
    expect(screen.getByRole('list', { name: 'Before you issue' })).toHaveTextContent(
      /no PAN or VAT number in its profile/,
    );
    press('Issue invoice');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('list', { name: 'Before you issue' })).toBeInTheDocument();
  });

  it('shows no warning on a draft without one', async () => {
    renderApp(path, { ...signedIn, [detailKey]: { body: draftInvoice } });
    await loaded('Draft invoice');
    expect(screen.queryByRole('list', { name: 'Before you issue' })).not.toBeInTheDocument();
  });

  it('shows where to pay and the due date on an issued invoice', async () => {
    renderApp(path, {
      ...signedIn,
      [detailKey]: {
        body: {
          ...issuedInvoice,
          sellerBank: {
            bankName: 'Synthetic Bank',
            accountName: 'Synthetic Seller Account',
            accountNumber: 'SYNTHETIC-ACCOUNT-000',
            branch: 'Synthetic Branch',
          },
          dueOn: '2026-12-31',
        },
      },
    });
    await loaded('AOS-2083/84-000001');
    const invoice = screen.getByRole('article');
    expect(within(invoice).getByText('Pay to')).toBeInTheDocument();
    expect(within(invoice).getByText('Synthetic Bank, Synthetic Branch')).toBeInTheDocument();
    expect(within(invoice).getByText('Account number: SYNTHETIC-ACCOUNT-000')).toBeInTheDocument();
    expect(within(invoice).getByText('31 Dec 2026')).toBeInTheDocument();
  });

  it('records a bank transfer without putting the reference in the address', async () => {
    const { changes } = renderApp(path, {
      ...signedIn,
      [detailKey]: { body: issuedInvoice },
      [`POST /admin/platform-invoices/${INVOICE_ID}/payments`]: {
        body: {
          organisationId: ORG_ID,
          invoiceId: INVOICE_ID,
          paymentId: 'f40000000000000000000001',
        },
      },
    });
    await loaded('AOS-2083/84-000001');
    press('Record payment');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Amount received')).toHaveValue('13560');
    fill('Amount received', '5000');
    fill('Our bank', 'Synthetic Bank');
    fill('Bank reference', 'SYNTHETIC-REF-000');
    fill('Reason', 'Seen on statement');
    press('Record payment');
    expect(await screen.findByText('Payment recorded')).toBeInTheDocument();
    const sent = changes()[0];
    expect(sent?.body).toMatchObject({
      amountMinor: 500_000,
      bankName: 'Synthetic Bank',
      bankReference: 'SYNTHETIC-REF-000',
    });
    expect(`${sent?.path ?? ''}${sent?.search ?? ''}`).not.toContain('SYNTHETIC-REF');
  });

  it('refuses a payment above what is outstanding before sending', async () => {
    const { changes } = renderApp(path, { ...signedIn, [detailKey]: { body: issuedInvoice } });
    await loaded('AOS-2083/84-000001');
    press('Record payment');
    fill('Amount received', '20000');
    fill('Our bank', 'Synthetic Bank');
    fill('Bank reference', 'SYNTHETIC-REF-000');
    fill('Reason', 'Seen on statement');
    press('Record payment');
    expect(await screen.findByText('More than is outstanding')).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('offers mark paid once payments cover what is due', async () => {
    const covered = {
      ...issuedInvoice,
      paymentStatus: 'part_paid',
      receivedMinor: issuedInvoice.totalMinor,
      outstandingMinor: 0,
      coveredByPayments: true,
    };
    const { changes } = renderApp(path, {
      ...signedIn,
      [detailKey]: { body: covered },
      [`POST /admin/platform-invoices/${INVOICE_ID}/mark-paid`]: changeResult,
    });
    await loaded('AOS-2083/84-000001');
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    press('Mark paid');
    fill('Reason', 'All received');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Mark paid' }),
    );
    expect(await screen.findByText('Invoice marked paid')).toBeInTheDocument();
    expect(changes()[0]?.path).toBe(`/admin/platform-invoices/${INVOICE_ID}/mark-paid`);
  });

  it('shows the API’s message when a credit note is over the limit', async () => {
    renderApp(path, {
      ...signedIn,
      [detailKey]: { body: issuedInvoice },
      [`POST /admin/platform-invoices/${INVOICE_ID}/credit-notes`]: apiError(409, 'conflict', {
        message: 'The credit is more than the invoice total less earlier credit notes',
      }),
    });
    await loaded('AOS-2083/84-000001');
    press('Credit note');
    fill('Amount, including VAT', '100');
    fill('Reason, printed on the credit note', 'Branch closed early');
    press('Issue credit note');
    expect(
      await screen.findByText(
        'The credit is more than the invoice total less earlier credit notes',
      ),
    ).toBeInTheDocument();
  });

  it('opens the browser’s print dialog', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderApp(path, { ...signedIn, [detailKey]: { body: issuedInvoice } });
    await loaded('AOS-2083/84-000001');
    press('Print');
    expect(print).toHaveBeenCalledOnce();
  });
});
