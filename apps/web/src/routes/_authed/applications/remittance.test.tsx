import { addDays, todayIso } from '@aos/ui';
import { chooseDatePreset, chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { remittanceOf } from '@/test/synthetic-fees';
import {
  APPLICATION_ID,
  applicationOf,
  illustrationIn,
  LOOKUPS,
  page,
  STAGES_PATH,
  stagesOf,
} from '@/test/synthetic-records';

const DETAIL = `/applications/${APPLICATION_ID}`;
const REMITTANCES = `${DETAIL}/remittances`;
const FIRST_RENDER_WAIT = { timeout: 3000 };
const ISSUED_NOC = {
  status: 'issued',
  appliedOn: '2026-11-01',
  issuedOn: '2026-11-20',
  nocNumber: 'SYNTHETIC-NOC-000',
  recordedBy: { id: 'm1', name: 'Synthetic Counsellor' },
  recordedAt: '2026-11-20T10:00:00.000Z',
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STAGES_PATH}`]: ok(stagesOf()),
    [`GET ${DETAIL}`]: ok(applicationOf({ noc: ISSUED_NOC })),
    [`GET ${DETAIL}/history`]: page([]),
    [`GET ${REMITTANCES}`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function remittances() {
  return screen.findByRole('heading', { name: 'Remittances' }, FIRST_RENDER_WAIT);
}

describe('remittances on the application', () => {
  it('lists payments sent to the institution', async () => {
    fakeApi(routes({ [`GET ${REMITTANCES}`]: page([remittanceOf(APPLICATION_ID)]) }));
    renderApp(DETAIL);
    const list = await screen.findByRole('list', { name: 'Remittances' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText('Synthetic Bank')).toBeInTheDocument();
    expect(within(list).getByText('AUD 5,000.00')).toBeInTheDocument();
  });

  it('says what appears here when none is recorded, with a picture', async () => {
    fakeApi(routes());
    renderApp(DETAIL);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No remittances recorded' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('explains and holds the action until the NOC is issued', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: ok(applicationOf()) }));
    renderApp(DETAIL);
    await remittances();
    expect(screen.getByRole('button', { name: 'Record remittance' })).toBeDisabled();
    expect(
      screen.getByText(
        /A remittance can be recorded only after the NOC is issued.*np\.noc-before-payment/,
      ),
    ).toBeInTheDocument();
  });

  it('records a remittance with bank, date, currency, amount and reference', async () => {
    const api = fakeApi(
      routes({
        [`POST ${REMITTANCES}`]: ok({ remittanceId: 'r1', applicationId: APPLICATION_ID }),
      }),
    );
    renderApp(DETAIL);
    await remittances();
    fireEvent.click(screen.getByRole('button', { name: 'Record remittance' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Bank'), {
      target: { value: 'Synthetic Bank' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Sent on'), 'Yesterday');
    chooseSegment('NPR');
    fireEvent.change(within(dialog).getByLabelText('Amount (NPR)'), {
      target: { value: '4,00,000' },
    });
    fireEvent.change(within(dialog).getByLabelText('Reference'), {
      target: { value: 'SYNTHETIC-SWIFT-001' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record remittance' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${REMITTANCES}`)[0]?.body).toEqual({
        bank: 'Synthetic Bank',
        paidOn: addDays(todayIso(), -1),
        amountMinor: 40_000_000,
        currency: 'NPR',
        reference: 'SYNTHETIC-SWIFT-001',
      }),
    );
  });

  it('clears a field’s message as soon as the field is filled, without pressing the button again', async () => {
    const api = fakeApi(routes());
    renderApp(DETAIL);
    await remittances();
    fireEvent.click(screen.getByRole('button', { name: 'Record remittance' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record remittance' }));
    expect(
      await within(dialog).findByText('Name the bank that sent the money.'),
    ).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Bank'), {
      target: { value: 'Synthetic Bank' },
    });
    expect(
      within(dialog).queryByText('Name the bank that sent the money.'),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByText('Write the reference on the bank’s advice.'),
    ).toBeInTheDocument();
    expect(api.callsTo(`POST ${REMITTANCES}`)).toHaveLength(0);
  });

  it('words the NOC refusal from the API in a plain sentence', async () => {
    fakeApi(
      routes({
        [`POST ${REMITTANCES}`]: apiError('conflict', [
          { path: 'noc_gate', message: 'noc_not_issued' },
          { path: 'rule', message: 'np.noc-before-payment' },
        ]),
      }),
    );
    renderApp(DETAIL);
    await remittances();
    fireEvent.click(screen.getByRole('button', { name: 'Record remittance' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Bank'), {
      target: { value: 'Synthetic Bank' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Sent on'), 'Today');
    fireEvent.change(within(dialog).getByLabelText('Amount (AUD)'), { target: { value: '5000' } });
    fireEvent.change(within(dialog).getByLabelText('Reference'), {
      target: { value: 'SYNTHETIC-SWIFT-002' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record remittance' }));
    expect(
      await within(dialog).findByText(/A remittance can be recorded only after the NOC is issued/),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the error state when remittances fail to load', async () => {
    fakeApi(routes({ [`GET ${REMITTANCES}`]: apiError('internal') }));
    renderApp(DETAIL);
    await remittances();
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
  });
});
