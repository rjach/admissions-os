import { addDays, addMonths, todayIso } from '@aos/ui';
import { chooseDatePreset, chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
  COMPLIANCE_DOCUMENT_ID,
  COMPLIANCE_LOOKUPS,
  DEPOSIT_ID,
  DEPOSIT_REQUIREMENT,
  LICENCE_ID,
  officeOf,
} from '@/test/synthetic-compliance';
import { BRANCH_ID, first, illustrationIn, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    ...COMPLIANCE_LOOKUPS,
    'GET /compliance/branches': page([officeOf()]),
    'GET /compliance/deposit-requirement': ok(DEPOSIT_REQUIREMENT),
    ...overrides,
  };
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('/compliance/licences', () => {
  it('shows the office’s licence as recorded and where it stands', async () => {
    fakeApi(routes());
    renderApp('/compliance/licences');
    const office = await screen.findByRole(
      'region',
      { name: 'Synthetic Town Office' },
      FIRST_RENDER_WAIT,
    );
    expect(within(office).getByText('SYNTHETIC-LICENCE-000')).toBeInTheDocument();
    expect(within(office).getByText('Expiring soon')).toBeInTheDocument();
    expect(
      within(office).getByText('No security deposit recorded for this office.'),
    ).toBeInTheDocument();
  });

  it('shows the pack’s deposit figure with its sources and says to check the official site', async () => {
    fakeApi(routes());
    renderApp('/compliance/licences');
    const figure = await screen.findByRole(
      'region',
      { name: 'What the regulator asks per office' },
      FIRST_RENDER_WAIT,
    );
    expect(await within(figure).findByText('NPR 999.00 per office')).toBeInTheDocument();
    expect(within(figure).getByText('N1, N2')).toBeInTheDocument();
    expect(within(figure).getByText('Medium: several secondary sources agree')).toBeInTheDocument();
    expect(
      within(figure).getByText(
        'This figure is not from a primary source. Check the official site before relying on it.',
      ),
    ).toBeInTheDocument();
  });

  it('warns when the pack is past its review date', async () => {
    fakeApi(
      routes({
        'GET /compliance/deposit-requirement': ok({
          ...DEPOSIT_REQUIREMENT,
          packNextReview: '2000-01-01',
        }),
      }),
    );
    renderApp('/compliance/licences');
    expect(
      await screen.findByText(
        'This figure is past its review date and may be out of date. Check the official site.',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('records a renewal with each detail as written on the licence', async () => {
    const api = fakeApi(
      routes({
        [`POST /compliance/branches/${BRANCH_ID}/licences`]: ok({ licenceId: LICENCE_ID }),
      }),
    );
    renderApp('/compliance/licences');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record renewal' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Licence number'), {
      target: { value: ' SYNTHETIC-LICENCE-001 ' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Issued on (AD)'), 'Today');
    await chooseDatePreset(within(dialog).getByLabelText('Expires on (AD)'), 'In 1 year');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record licence' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /compliance/branches/${BRANCH_ID}/licences`)[0]?.body).toEqual({
        number: 'SYNTHETIC-LICENCE-001',
        issuingBody: 'Synthetic Issuing Body',
        issuedOn: todayIso(),
        expiresOn: addMonths(todayIso(), 12),
      }),
    );
    expect(await screen.findByText('Licence recorded')).toBeInTheDocument();
  });

  it('asks for what is missing before sending anything', async () => {
    const api = fakeApi(
      routes({
        'GET /compliance/branches': page([officeOf({ licence: null, licenceStatus: 'missing' })]),
      }),
    );
    renderApp('/compliance/licences');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record licence' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record licence' }));
    expect(await within(dialog).findByText('Write the licence number.')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose the expiry date written on it.')).toBeInTheDocument();
    expect(api.calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });

  it('corrects the licence by sending only what changed', async () => {
    const api = fakeApi(
      routes({ [`PATCH /compliance/licences/${LICENCE_ID}`]: ok({ licenceId: LICENCE_ID }) }),
    );
    renderApp('/compliance/licences');
    fireEvent.click(await screen.findByRole('button', { name: 'Correct' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Issuing body'), {
      target: { value: 'Synthetic Corrected Body' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save correction' }));
    await waitFor(() =>
      expect(api.callsTo(`PATCH /compliance/licences/${LICENCE_ID}`)[0]?.body).toEqual({
        issuingBody: 'Synthetic Corrected Body',
      }),
    );
  });

  it('records a deposit with an expiry date', async () => {
    const api = fakeApi(
      routes({
        [`POST /compliance/branches/${BRANCH_ID}/deposits`]: ok({ depositId: DEPOSIT_ID }),
      }),
    );
    renderApp('/compliance/licences');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record deposit' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    chooseSegment('Security issued by a bank');
    fireEvent.change(within(dialog).getByLabelText('Bank'), {
      target: { value: 'Synthetic Bank' },
    });
    fireEvent.change(within(dialog).getByLabelText('Reference'), {
      target: { value: 'SYNTHETIC-BG-000' },
    });
    fireEvent.change(within(dialog).getByLabelText('Amount (NPR)'), { target: { value: '1,234' } });
    await chooseDatePreset(
      within(dialog).getByLabelText('Deposited or issued on (AD)'),
      'Yesterday',
    );
    await chooseDatePreset(within(dialog).getByLabelText('Expires on (AD)'), 'In 1 year');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record deposit' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /compliance/branches/${BRANCH_ID}/deposits`)[0]?.body).toEqual({
        form: 'bank_guarantee',
        bank: 'Synthetic Bank',
        reference: 'SYNTHETIC-BG-000',
        amountMinor: 123_400,
        depositedOn: addDays(todayIso(), -1),
        expiresOn: addMonths(todayIso(), 12),
      }),
    );
  });

  it('gives a refused licence a sentence, never the server’s words', async () => {
    fakeApi(
      routes({
        [`POST /compliance/branches/${BRANCH_ID}/licences`]: apiError('invalid_input', [
          { path: 'body.issuedOn', message: 'The date cannot be in the future' },
        ]),
      }),
    );
    renderApp('/compliance/licences');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record renewal' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Licence number'), {
      target: { value: 'SYNTHETIC-LICENCE-001' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Issued on (AD)'), 'Today');
    await chooseDatePreset(within(dialog).getByLabelText('Expires on (AD)'), 'In 1 year');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record licence' }));
    expect(
      await within(dialog).findByText('The issue date cannot be after today.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('lists the licence files and opens one through a short-lived link', async () => {
    const api = fakeApi(
      routes({
        [`GET /compliance/documents?purpose=licence&subjectId=${LICENCE_ID}`]: page([
          {
            id: COMPLIANCE_DOCUMENT_ID,
            purpose: 'licence',
            subjectId: LICENCE_ID,
            status: 'current',
            format: 'pdf',
            pages: 1,
            bytes: 20480,
            sha256: null,
            uploadedBy: { id: 'm', name: 'Synthetic Owner' },
            createdAt: '2026-12-01T10:00:00.000Z',
          },
        ]),
        [`POST /compliance/documents/${COMPLIANCE_DOCUMENT_ID}/download-link`]: ok({
          documentId: COMPLIANCE_DOCUMENT_ID,
          url: 'https://storage.synthetic.invalid/file',
          expiresInSeconds: 300,
        }),
      }),
    );
    renderApp('/compliance/licences');
    const office = await screen.findByRole(
      'region',
      { name: 'Synthetic Town Office' },
      FIRST_RENDER_WAIT,
    );
    fireEvent.click(first(within(office).getAllByRole('button', { name: 'Files' })));
    const dialog = await screen.findByRole('dialog', {
      name: 'Licence files of Synthetic Town Office',
    });
    expect(await within(dialog).findByText('PDF, 20 KB')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Upload a new file' })).toBeInTheDocument();
    const tab = { location: { replace: vi.fn() }, opener: null, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open' }));
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith('https://storage.synthetic.invalid/file'),
    );
    expect(
      api.callsTo(`POST /compliance/documents/${COMPLIANCE_DOCUMENT_ID}/download-link`),
    ).toHaveLength(1);
  });

  it('shows a branch manager the records without the owner’s actions', async () => {
    fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/compliance/licences');
    await screen.findByText('SYNTHETIC-LICENCE-000', {}, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Record renewal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Correct' })).not.toBeInTheDocument();
  });

  it('says there are no open offices, with a picture', async () => {
    fakeApi(routes({ 'GET /compliance/branches': page([]) }));
    renderApp('/compliance/licences');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No open offices' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows an error with a retry when the offices fail to load', async () => {
    fakeApi(routes({ 'GET /compliance/branches': apiError('internal') }));
    renderApp('/compliance/licences');
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows the loading state while the offices load', async () => {
    fakeApi(routes({ 'GET /compliance/branches': 'never' }));
    renderApp('/compliance/licences');
    expect(
      await screen.findByRole(
        'status',
        { name: 'Loading licences and deposits' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('tells a finance colleague they have no access', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'finance' })));
    renderApp('/compliance/licences');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /compliance/branches')).toHaveLength(0);
  });
});
