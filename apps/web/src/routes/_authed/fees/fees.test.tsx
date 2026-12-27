import { chooseOption, openMenu, pickFromCombobox } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  FEE_STUDENT,
  invoiceRowOf,
  REFUND_ID,
  refundOf,
  SCHEDULE,
  SCHEDULE_ITEM_ID,
} from '@/test/synthetic-fees';
import { illustrationIn, page, STUDENT_ID } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const SCHEDULE_PICKER = 'GET /fee-schedule?status=active&limit=100';
const VAT_TERMS = {
  vatNumber: 'SYNTHETIC-PAN-000',
  rateBasisPoints: 1300,
  packCode: 'np',
  packVersion: '0.2.0',
  unavailableReason: null,
};
const ISSUED = ok({ invoiceId: 'i2', number: 'INV-000002' });

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    'GET /invoices': page([invoiceRowOf()]),
    'GET /refunds': page([refundOf()]),
    'GET /fees/owed-after-refusal': page([
      { student: FEE_STUDENT, owedMinor: 1_250_000, currency: 'NPR' },
    ]),
    'GET /fee-schedule?status=active': SCHEDULE,
    [SCHEDULE_PICKER]: SCHEDULE,
    'GET /fees/vat-terms': ok(VAT_TERMS),
    'POST /fees/students/search': ok({ items: [FEE_STUDENT] }),
    ...overrides,
  };
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('/fees invoices', () => {
  it('lists invoices with what is outstanding and a link to each', async () => {
    fakeApi(routes());
    renderApp('/fees');
    const list = await screen.findByRole('list', { name: 'Invoices' }, FIRST_RENDER_WAIT);
    expect(within(list).getByRole('link', { name: 'INV-000001' })).toHaveAttribute(
      'href',
      '/fees/invoices/00000000000000000000a601',
    );
    expect(within(list).getByText('NPR 15,000.00 outstanding')).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'Synthetic Student' })).toHaveAttribute(
      'href',
      `/fees/students/${STUDENT_ID}`,
    );
  });

  it('filters by state as it is chosen', async () => {
    const api = fakeApi(routes({ 'GET /invoices?status=unpaid': page([]) }));
    renderApp('/fees');
    await chooseOption(
      await screen.findByLabelText('Invoice status', {}, FIRST_RENDER_WAIT),
      'Unpaid',
    );
    const heading = await screen.findByRole('heading', { name: 'Nothing matches this filter' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(api.callsTo('GET /invoices?status=unpaid')).toHaveLength(1);
  });

  it('says what appears here when there are no invoices, with a picture', async () => {
    fakeApi(routes({ 'GET /invoices': page([]) }));
    renderApp('/fees');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No invoices yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ 'GET /invoices': apiError('internal') }));
    renderApp('/fees');
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the loading state while the invoices load', async () => {
    fakeApi(routes({ 'GET /invoices': 'never' }));
    renderApp('/fees');
    expect(
      await screen.findByRole('status', { name: 'Loading fees' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('tells a role without fee access so, without asking the API', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'front_desk' })));
    renderApp('/fees');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /invoices')).toHaveLength(0);
  });

  it.each([
    ['finance', true],
    ['branch_manager', true],
    ['counsellor', false],
  ] as const)('shows the Fees place to %s: %s', async (role, shown) => {
    fakeApi(
      routes(
        {
          'GET /today': ok({
            until: '2026-12-13T00:00:00.000Z',
            tasks: { total: 0, items: [] },
            followUps: { total: 0, items: [] },
            filesWaitingOnMe: { total: 0, items: [] },
          }),
        },
        sessionAs({ role }),
      ),
    );
    renderApp('/fees');
    await screen.findByRole('heading', { name: 'Fees', level: 1 }, FIRST_RENDER_WAIT);
    const nav = screen.getAllByRole('navigation', { name: 'Workspace' })[0];
    if (!nav) throw new Error('No sidebar');
    expect(within(nav).queryByRole('link', { name: 'Fees' }) !== null).toBe(shown);
  });
});

describe('issue invoice', () => {
  async function openDialog(session = OWNER_SESSION, overrides: Record<string, unknown> = {}) {
    const api = fakeApi(routes({ 'POST /invoices': ISSUED, ...overrides }, session));
    renderApp('/fees');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Issue invoice' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    await pickFromCombobox(
      await within(dialog).findByLabelText('Student'),
      'Synthetic Student',
      'Synth',
    );
    await pickFromCombobox(within(dialog).getByLabelText('Add a fee'), /Synthetic counselling fee/);
    return { api, dialog };
  }

  it('picks the student by name, adds a fee from the schedule and issues it', async () => {
    const { api, dialog } = await openDialog();
    expect(api.callsTo('POST /fees/students/search')[0]?.body).toEqual({
      text: 'Synth',
      limit: 20,
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    await waitFor(() =>
      expect(api.callsTo('POST /invoices')[0]?.body).toEqual({
        studentId: STUDENT_ID,
        lines: [{ scheduleItemId: SCHEDULE_ITEM_ID }],
      }),
    );
    expect(await screen.findByText('Invoice INV-000002 issued')).toBeInTheDocument();
  });

  it('offers no change of amount without the override permission', async () => {
    const { dialog } = await openDialog(sessionAs({ role: 'finance' }));
    expect(
      within(dialog).queryByRole('button', { name: /Change the amount/ }),
    ).not.toBeInTheDocument();
  });

  it('asks why a changed amount differs before issuing, and sends the reason', async () => {
    const { api, dialog } = await openDialog();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'Change the amount of Synthetic counselling fee',
      }),
    );
    fireEvent.change(within(dialog).getByLabelText('Amount for Synthetic counselling fee (NPR)'), {
      target: { value: '20000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    const reason = within(dialog).getByLabelText(
      'Why Synthetic counselling fee differs from the schedule',
    );
    expect(reason).toHaveAccessibleDescription('Say why this fee differs from the schedule.');
    expect(api.callsTo('POST /invoices')).toHaveLength(0);
    fireEvent.change(reason, { target: { value: 'Synthetic agreed discount' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    await waitFor(() =>
      expect(api.callsTo('POST /invoices')[0]?.body).toEqual({
        studentId: STUDENT_ID,
        lines: [
          {
            scheduleItemId: SCHEDULE_ITEM_ID,
            amountMinor: 2_000_000,
            overrideReason: 'Synthetic agreed discount',
          },
        ],
      }),
    );
  });

  it('says plainly when the pack has no VAT rate', async () => {
    const { dialog } = await openDialog(OWNER_SESSION, {
      'POST /invoices': apiError('conflict', [
        { path: 'vat', message: 'vat_rate_unavailable' },
        { path: 'pack_figure', message: 'np.vat.standard_rate' },
      ]),
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue invoice' }));
    expect(
      await within(dialog).findByText(/The VAT rate is not in the Nepal country pack yet/),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('works out each line’s VAT and the total with the pack’s rate', async () => {
    const { dialog } = await openDialog();
    const line = within(within(dialog).getByRole('list', { name: 'Invoice lines' })).getByText(
      'VAT NPR 3,250.00',
    );
    expect(line).toBeInTheDocument();
    expect(within(dialog).getByText('VAT at 13%').nextElementSibling).toHaveTextContent(
      'NPR 3,250.00',
    );
    expect(within(dialog).getByText('Total').nextElementSibling).toHaveTextContent('NPR 28,250.00');
  });

  it.each([
    ['the owner', OWNER_SESSION, true],
    ['finance', sessionAs({ role: 'finance' }), false],
  ])('says no VAT is added without a VAT number, to %s', async (_who, session, linked) => {
    const { dialog } = await openDialog(session, {
      'GET /fees/vat-terms': ok({
        ...VAT_TERMS,
        vatNumber: null,
        rateBasisPoints: null,
        unavailableReason: 'no_vat_number',
      }),
    });
    expect(
      within(dialog).getByText(/No VAT is added: your organisation has no VAT number/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Total').nextElementSibling).toHaveTextContent('NPR 25,000.00');
    expect(within(dialog).queryByRole('link', { name: 'Set the VAT number' }) !== null).toBe(
      linked,
    );
    expect(within(dialog).getByRole('button', { name: 'Issue invoice' })).toBeEnabled();
  });

  it('holds issuing while a fee with VAT is chosen and the pack has no settled rate', async () => {
    const { api, dialog } = await openDialog(OWNER_SESSION, {
      'GET /fees/vat-terms': ok({
        ...VAT_TERMS,
        rateBasisPoints: null,
        unavailableReason: 'rate_unavailable',
      }),
    });
    expect(
      within(dialog).getByText(
        /cannot carry VAT until the VAT rate is confirmed in the Nepal country pack/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Issue invoice' })).toBeDisabled();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove Synthetic counselling fee' }),
    );
    await pickFromCombobox(within(dialog).getByLabelText('Add a fee'), /Synthetic file fee/);
    const issue = within(dialog).getByRole('button', { name: 'Issue invoice' });
    expect(issue).toBeEnabled();
    fireEvent.click(issue);
    await waitFor(() => expect(api.callsTo('POST /invoices')).toHaveLength(1));
  });
});

describe('/fees refunds', () => {
  it('lets the owner approve a requested refund', async () => {
    const api = fakeApi(
      routes({ [`POST /refunds/${REFUND_ID}/decision`]: ok({ refundId: REFUND_ID }) }),
    );
    renderApp('/fees?view=refunds');
    openMenu(
      await screen.findByRole(
        'button',
        { name: 'Manage the refund of NPR 5,000.00' },
        FIRST_RENDER_WAIT,
      ),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Approve refund' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve refund' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /refunds/${REFUND_ID}/decision`)[0]?.body).toEqual({
        decision: 'approved',
      }),
    );
  });

  it('asks why before declining', async () => {
    const api = fakeApi(routes());
    renderApp('/fees?view=refunds');
    openMenu(
      await screen.findByRole(
        'button',
        { name: 'Manage the refund of NPR 5,000.00' },
        FIRST_RENDER_WAIT,
      ),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Decline refund' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline refund' }));
    expect(within(dialog).getByLabelText('Note')).toHaveAccessibleDescription(
      'Say why the refund is declined.',
    );
    expect(api.callsTo(`POST /refunds/${REFUND_ID}/decision`)).toHaveLength(0);
  });

  it('offers finance no decision on a requested refund', async () => {
    fakeApi(
      routes(
        { 'GET /refunds': page([refundOf({ nextStatuses: [] })]) },
        sessionAs({ role: 'finance' }),
      ),
    );
    renderApp('/fees?view=refunds');
    await screen.findByRole('list', { name: 'Refunds' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: /Manage the refund/ })).not.toBeInTheDocument();
  });
});

describe('/fees owed after refusal and schedule', () => {
  it('lists students owed a refund after a refusal', async () => {
    fakeApi(routes());
    renderApp('/fees?view=owed');
    const list = await screen.findByRole(
      'list',
      { name: 'Refunds owed after a refusal' },
      FIRST_RENDER_WAIT,
    );
    expect(within(list).getByText('NPR 12,500.00 owed')).toBeInTheDocument();
  });

  it('shows each fee’s refund share as a percent', async () => {
    fakeApi(routes());
    renderApp('/fees?view=schedule');
    const list = await screen.findByRole('list', { name: 'Fee schedule' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText(/Refund if the visa is refused: 50%/)).toBeInTheDocument();
    expect(within(list).getByText(/Refund if the visa is refused: 12.5%/)).toBeInTheDocument();
  });

  it('adds a fee with the refund share stored in basis points', async () => {
    const api = fakeApi(routes({ 'POST /fee-schedule': ok({ scheduleItemId: 's9' }) }));
    renderApp('/fees?view=schedule');
    fireEvent.click(await screen.findByRole('button', { name: 'Add fee' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: 'Synthetic visa file fee' },
    });
    fireEvent.change(within(dialog).getByLabelText('Amount (NPR)'), { target: { value: '15000' } });
    fireEvent.change(within(dialog).getByLabelText('Refund if the visa is refused (%)'), {
      target: { value: '25' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add fee' }));
    await waitFor(() =>
      expect(api.callsTo('POST /fee-schedule')[0]?.body).toEqual({
        name: 'Synthetic visa file fee',
        amountMinor: 1_500_000,
        vatApplies: true,
        refusalRefundBps: 2500,
      }),
    );
  });

  it('shows the text to copy for the consultancy’s website', async () => {
    fakeApi(
      routes({
        'GET /fee-schedule/publication': ok({
          text: 'Synthetic counselling fee: Rs 25,000.00 plus VAT',
          itemCount: 1,
          generatedOn: '2026-12-07',
        }),
      }),
    );
    renderApp('/fees?view=schedule');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Copy for your website' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Synthetic counselling fee: Rs 25,000.00 plus VAT'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Copy text' })).toBeInTheDocument();
  });

  it('hides schedule changes from a branch manager', async () => {
    fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/fees?view=schedule');
    await screen.findByRole('list', { name: 'Fee schedule' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Add fee' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Manage Synthetic/ })).not.toBeInTheDocument();
  });
});
