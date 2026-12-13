import { chooseDatePreset, chooseOption, chooseSegment, openMenu } from '@aos/ui/test';
import { todayIso } from '@aos/ui';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { INVOICE_ID, invoiceRowOf, receiptRowOf, studentFeesOf } from '@/test/synthetic-fees';
import { APPLICATION_ID, illustrationIn, page, STUDENT_ID } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const PATH = `/fees/students/${STUDENT_ID}`;
const FEES = `GET /students/${STUDENT_ID}/fees`;

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    [FEES]: ok(studentFeesOf()),
    ...overrides,
  };
}

async function openPaymentDialog() {
  openMenu(await screen.findByRole('button', { name: 'Manage INV-000001' }, FIRST_RENDER_WAIT));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Record payment' }));
  return screen.findByRole('dialog');
}

describe('one student’s fees', () => {
  it('shows the name, totals, invoices and receipts', async () => {
    fakeApi(routes());
    renderApp(PATH);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Synthetic Student', level: 1 },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Outstanding').nextElementSibling).toHaveTextContent('NPR 15,000.00');
    expect(screen.getByRole('list', { name: 'Invoices' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Receipts' })).getByRole('link', {
        name: 'RCT-000001',
      }),
    ).toBeInTheDocument();
  });

  it('shows the refund owed after a refusal under the consultancy’s terms', async () => {
    fakeApi(routes({ [FEES]: ok(studentFeesOf({ refusalRefund: { owedMinor: 500_000 } })) }));
    renderApp(PATH);
    expect(
      await screen.findByText(
        /A visa refusal is recorded for this student\. Under the refund terms in your fee schedule, NPR 5,000.00 is owed/,
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('says what appears when the student has no fees, with the way to start', async () => {
    fakeApi(routes({ [FEES]: ok(studentFeesOf({ invoices: [], receipts: [] })) }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'No fees yet' }, FIRST_RENDER_WAIT);
    const state = heading.closest('[role="status"]');
    expect(illustrationIn(state)).not.toBeNull();
    expect(
      within(state as HTMLElement).getByRole('button', { name: 'Issue invoice' }),
    ).toBeInTheDocument();
  });

  it('says the student is not available when out of scope', async () => {
    fakeApi(routes({ [FEES]: apiError('not_found') }));
    renderApp(PATH);
    const heading = await screen.findByRole(
      'heading',
      { name: 'This student is not available' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state with a retry', async () => {
    fakeApi(routes({ [FEES]: apiError('internal') }));
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the loading state while the fees load', async () => {
    fakeApi(routes({ [FEES]: 'never' }));
    renderApp(PATH);
    expect(
      await screen.findByRole('status', { name: 'Loading fees' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('keeps a front desk person out without asking the API', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'front_desk' })));
    renderApp(PATH);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo(FEES)).toHaveLength(0);
  });
});

describe('record a payment', () => {
  it('offers bank and digital channels only, with no cash', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const dialog = await openPaymentDialog();
    fireEvent.keyDown(within(dialog).getByLabelText('Channel'), { key: 'Enter' });
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(options).toEqual([
      'Bank transfer',
      'Bank deposit',
      'Cheque',
      'ConnectIPS',
      'Fonepay',
      'eSewa',
      'Khalti',
    ]);
    expect(options.some((name) => /cash/i.test(name))).toBe(false);
  });

  it('refuses more than is outstanding before asking the API', async () => {
    const api = fakeApi(routes());
    renderApp(PATH);
    const dialog = await openPaymentDialog();
    const amount = within(dialog).getByLabelText('Amount received (NPR)');
    expect(amount).toHaveValue('15000.00');
    fireEvent.change(amount, { target: { value: '15000.01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(amount).toHaveAccessibleDescription('This is more than the NPR 15,000.00 outstanding.');
    expect(api.callsTo(`POST /invoices/${INVOICE_ID}/receipts`)).toHaveLength(0);
  });

  it('records a payment with its channel, date and reference', async () => {
    const api = fakeApi(
      routes({
        [`POST /invoices/${INVOICE_ID}/receipts`]: ok({ receiptId: 'r2', number: 'RCT-000002' }),
      }),
    );
    renderApp(PATH);
    const dialog = await openPaymentDialog();
    fireEvent.change(within(dialog).getByLabelText('Amount received (NPR)'), {
      target: { value: '5000' },
    });
    await chooseOption(within(dialog).getByLabelText('Channel'), 'eSewa');
    await chooseDatePreset(within(dialog).getByLabelText('Paid on'), 'Today');
    fireEvent.change(within(dialog).getByLabelText('Bank or transaction reference'), {
      target: { value: 'SYNTHETIC-REF-001' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /invoices/${INVOICE_ID}/receipts`)[0]?.body).toEqual({
        amountMinor: 500_000,
        channel: 'esewa',
        paidOn: todayIso(),
        bankReference: 'SYNTHETIC-REF-001',
      }),
    );
    expect(await screen.findByText('Receipt RCT-000002 recorded')).toBeInTheDocument();
  });

  it('asks for the reference and the date', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const dialog = await openPaymentDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(
      within(dialog).getByLabelText('Bank or transaction reference'),
    ).toHaveAccessibleDescription('Write the reference from the bank slip or the app.');
    expect(within(dialog).getByLabelText('Paid on')).toHaveAccessibleDescription(
      'Choose the day the money was paid.',
    );
  });
});

describe('void and refund', () => {
  it('voids an unpaid invoice with a reason', async () => {
    const api = fakeApi(
      routes({
        [FEES]: ok(
          studentFeesOf({
            invoices: [
              {
                ...invoiceRowOf({
                  receivedMinor: 0,
                  outstandingMinor: 2_500_000,
                  paymentStatus: 'unpaid',
                }),
                lines: [],
              },
            ],
            receipts: [],
          }),
        ),
        [`POST /invoices/${INVOICE_ID}/void`]: ok({ invoiceId: INVOICE_ID, number: 'INV-000001' }),
      }),
    );
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Manage INV-000001' }, FIRST_RENDER_WAIT));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Void invoice' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Synthetic wrong fee' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Void invoice' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /invoices/${INVOICE_ID}/void`)[0]?.body).toEqual({
        reason: 'Synthetic wrong fee',
      }),
    );
  });

  it('offers no invoice void once a payment is recorded, only the receipt void', async () => {
    fakeApi(routes());
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Manage INV-000001' }, FIRST_RENDER_WAIT));
    await screen.findByRole('menuitem', { name: 'Record payment' });
    expect(screen.queryByRole('menuitem', { name: 'Void invoice' })).not.toBeInTheDocument();
  });

  it('words the refusal when refunds rely on a receipt', async () => {
    fakeApi(
      routes({
        [`POST /receipts/${receiptRowOf().id}/void`]: apiError('conflict', [
          { path: 'receipt', message: 'refunds_exceed_received' },
        ]),
      }),
    );
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Manage RCT-000001' }, FIRST_RENDER_WAIT));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Void receipt' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Synthetic bounced' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Void receipt' }));
    expect(await within(dialog).findByText(/rely on this payment/)).toBeInTheDocument();
  });

  it('requests a refund of at most what can be refunded', async () => {
    const api = fakeApi(
      routes({ [`POST /students/${STUDENT_ID}/refunds`]: ok({ refundId: 'f2' }) }),
    );
    renderApp(PATH);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Request refund' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    await chooseOption(within(dialog).getByLabelText('Reason'), 'Student withdrew');
    const amount = within(dialog).getByLabelText('Amount (NPR)');
    fireEvent.change(amount, { target: { value: '10001' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request refund' }));
    expect(amount).toHaveAccessibleDescription('At most NPR 10,000.00 can be refunded.');
    fireEvent.change(amount, { target: { value: '4000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request refund' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /students/${STUDENT_ID}/refunds`)[0]?.body).toEqual({
        amountMinor: 400_000,
        reasonCategory: 'student_withdrew',
      }),
    );
  });
});

describe('remittances on the student’s fees page (B-015)', () => {
  const FINANCE_SESSION = sessionAs({ role: 'finance' });
  const REMITTANCES = `/applications/${APPLICATION_ID}/remittances`;
  const APPLICATION = {
    id: APPLICATION_ID,
    providerName: 'Synthetic University',
    courseName: 'Bachelor of Synthetic Studies',
    intake: '2027-02',
    nocIssued: true,
  };

  function withApplication(nocIssued: boolean) {
    return routes(
      {
        [FEES]: ok(studentFeesOf({ applications: [{ ...APPLICATION, nocIssued }] })),
        [`GET ${REMITTANCES}`]: page([]),
        [`POST ${REMITTANCES}`]: ok({ remittanceId: 'r1', applicationId: APPLICATION_ID }),
      },
      FINANCE_SESSION,
    );
  }

  it('lets finance record a remittance without opening the application', async () => {
    const api = fakeApi(withApplication(true));
    renderApp(PATH);
    await screen.findByRole(
      'heading',
      { name: 'Remittances to Synthetic University' },
      FIRST_RENDER_WAIT,
    );
    expect(
      screen.getByText(/Bachelor of Synthetic Studies, February 2027 intake/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record remittance' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Bank'), {
      target: { value: 'Synthetic Bank' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Sent on'), 'Yesterday');
    chooseSegment('AUD');
    fireEvent.change(within(dialog).getByLabelText('Amount (AUD)'), { target: { value: '5000' } });
    fireEvent.change(within(dialog).getByLabelText('Reference'), {
      target: { value: 'SYNTHETIC-SWIFT-003' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record remittance' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${REMITTANCES}`)[0]?.body).toMatchObject({
        bank: 'Synthetic Bank',
        currency: 'AUD',
        amountMinor: 500_000,
        reference: 'SYNTHETIC-SWIFT-003',
      }),
    );
  });

  it('holds the action until the NOC is issued', async () => {
    fakeApi(withApplication(false));
    renderApp(PATH);
    await screen.findByRole(
      'heading',
      { name: 'Remittances to Synthetic University' },
      FIRST_RENDER_WAIT,
    );
    expect(screen.getByRole('button', { name: 'Record remittance' })).toBeDisabled();
  });

  it('shows no remittance section for a student with no application', async () => {
    fakeApi(routes({}, FINANCE_SESSION));
    renderApp(PATH);
    await screen.findByRole('heading', { name: 'Synthetic Student', level: 1 }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('heading', { name: /Remittances to/ })).not.toBeInTheDocument();
  });
});
