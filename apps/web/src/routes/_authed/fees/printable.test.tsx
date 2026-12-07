import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { INVOICE_ID, invoiceOf, RECEIPT_ID, receiptOf } from '@/test/synthetic-fees';
import { illustrationIn } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const INVOICE = `/fees/invoices/${INVOICE_ID}`;
const RECEIPT = `/fees/receipts/${RECEIPT_ID}`;

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    [`GET /invoices/${INVOICE_ID}`]: ok(invoiceOf()),
    [`GET /receipts/${RECEIPT_ID}`]: ok(receiptOf()),
    ...overrides,
  };
}

describe('printable invoice', () => {
  it('prints the issuer, the student, the lines with VAT and the totals', async () => {
    fakeApi(routes());
    renderApp(INVOICE);
    const invoice = await screen.findByRole(
      'article',
      { name: 'Invoice INV-000001' },
      FIRST_RENDER_WAIT,
    );
    expect(within(invoice).getByText('Synthetic Consultancy Private Limited')).toBeInTheDocument();
    expect(within(invoice).getByText('Trading as Synthetic Consultancy')).toBeInTheDocument();
    expect(within(invoice).getByText('Licence number: SYNTHETIC-LICENCE-000')).toBeInTheDocument();
    expect(within(invoice).getByText('VAT number (PAN): SYNTHETIC-PAN-000')).toBeInTheDocument();
    expect(within(invoice).getByText('Branch: Synthetic Town Office')).toBeInTheDocument();
    expect(within(invoice).getByText('Synthetic Student')).toBeInTheDocument();
    const lines = within(invoice).getByRole('table', { name: 'Fees on this invoice' });
    expect(within(lines).getByText('Synthetic counselling fee')).toBeInTheDocument();
    expect(within(lines).getByText('VAT at 13%')).toBeInTheDocument();
    expect(within(lines).getAllByText('NPR 28,250.00')).toHaveLength(2);
    expect(
      within(invoice).getByText(/Fees are received by bank or digital channel only/),
    ).toBeInTheDocument();
    expect(within(invoice).queryByText('Void')).not.toBeInTheDocument();
  });

  it('marks a void invoice with its reason', async () => {
    fakeApi(
      routes({
        [`GET /invoices/${INVOICE_ID}`]: ok(
          invoiceOf({
            paymentStatus: 'void',
            void: {
              voidedAt: '2026-12-05T10:00:00.000Z',
              reason: 'Synthetic wrong fee',
              voidedBy: null,
            },
          }),
        ),
      }),
    );
    renderApp(INVOICE);
    const note = await screen.findByRole('note', {}, FIRST_RENDER_WAIT);
    expect(within(note).getByText('Void')).toBeInTheDocument();
    expect(within(note).getByText(/Reason: Synthetic wrong fee/)).toBeInTheDocument();
  });

  it('opens the print dialog', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    fakeApi(routes());
    renderApp(INVOICE);
    fireEvent.click(await screen.findByRole('button', { name: 'Print' }, FIRST_RENDER_WAIT));
    expect(print).toHaveBeenCalledOnce();
  });

  it('says the invoice is not available when out of scope', async () => {
    fakeApi(routes({ [`GET /invoices/${INVOICE_ID}`]: apiError('not_found') }));
    renderApp(INVOICE);
    const heading = await screen.findByRole(
      'heading',
      { name: 'This invoice is not available' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state', async () => {
    fakeApi(routes({ [`GET /invoices/${INVOICE_ID}`]: apiError('internal') }));
    renderApp(INVOICE);
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('keeps a role without fee access out', async () => {
    fakeApi(routes({}, sessionAs({ role: 'documentation_officer' })));
    renderApp(INVOICE);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });
});

describe('printable receipt', () => {
  it('prints the amount, channel and reference', async () => {
    fakeApi(routes());
    renderApp(RECEIPT);
    const receipt = await screen.findByRole(
      'article',
      { name: 'Receipt RCT-000001' },
      FIRST_RENDER_WAIT,
    );
    expect(within(receipt).getByText('ConnectIPS')).toBeInTheDocument();
    expect(within(receipt).getByText('SYNTHETIC-REF-000')).toBeInTheDocument();
    expect(within(receipt).getByText('NPR 10,000.00')).toBeInTheDocument();
    expect(within(receipt).getByText('INV-000001')).toBeInTheDocument();
  });

  it('marks a void receipt', async () => {
    fakeApi(
      routes({
        [`GET /receipts/${RECEIPT_ID}`]: ok(
          receiptOf({
            state: 'void',
            void: {
              voidedAt: '2026-12-05T10:00:00.000Z',
              reason: 'Synthetic bounced',
              voidedBy: null,
            },
          }),
        ),
      }),
    );
    renderApp(RECEIPT);
    expect(
      await screen.findByText(/Reason: Synthetic bounced/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('says the receipt is not available when out of scope', async () => {
    fakeApi(routes({ [`GET /receipts/${RECEIPT_ID}`]: apiError('not_found') }));
    renderApp(RECEIPT);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'This receipt is not available' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });
});
