import { addDays, todayIso } from '@aos/ui';
import { chooseDatePreset, chooseSegment, openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  APPLICATION_ID,
  applicationOf,
  illustrationIn,
  ITEM_ID,
  LOOKUPS,
  page,
  STAGES_PATH,
  stagesOf,
  STUDENT_ID,
  VISA_CASE_ID,
  VISA_STAGES_PATH,
  visaCaseOf,
  visaStagesOf,
} from '@/test/synthetic-records';

const DETAIL = `/applications/${APPLICATION_ID}`;
const CHANGED = ok({ applicationId: APPLICATION_ID, studentId: STUDENT_ID });
const ISSUED_NOC = {
  status: 'issued',
  appliedOn: '2026-11-01',
  issuedOn: '2026-11-20',
  nocNumber: 'SYNTHETIC-NOC-000',
  recordedBy: { id: 'm1', name: 'Synthetic Counsellor' },
  recordedAt: '2026-11-20T10:00:00.000Z',
};
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STAGES_PATH}`]: ok(stagesOf()),
    [`GET ${DETAIL}`]: ok(
      applicationOf({
        stage: 'unconditional_offer',
        nextStages: ['accepted_deposit_paid', 'withdrawn'],
        nocDocuments: {
          checklistGenerated: true,
          items: [
            {
              checklistItemId: ITEM_ID,
              documentType: 'np.synthetic_noc_form',
              nameEn: 'Synthetic NOC form',
              status: 'approved',
            },
            {
              checklistItemId: null,
              documentType: 'np.synthetic_offer',
              nameEn: 'Synthetic offer letter',
              status: null,
            },
          ],
          undetermined: [],
        },
      }),
    ),
    [`GET ${DETAIL}/history`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('NOC on the application', () => {
  it('shows that no NOC is recorded, and the documents the NOC application needs', async () => {
    fakeApi(routes());
    renderApp(DETAIL);
    expect(
      await screen.findByText(
        /No NOC is recorded yet\. The deposit cannot be recorded/,
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Documents for the NOC application' });
    expect(within(list).getByText('Synthetic NOC form')).toBeInTheDocument();
    expect(within(list).getByText('Approved')).toBeInTheDocument();
    expect(within(list).getByText('Not on the checklist yet')).toBeInTheDocument();
  });

  it('shows an issued NOC with its dates and number', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: ok(applicationOf({ noc: ISSUED_NOC })) }));
    renderApp(DETAIL);
    expect(await screen.findByText('SYNTHETIC-NOC-000', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByText('20 Nov 2026')).toBeInTheDocument();
  });

  it('says where the NOC documents come from when there is no checklist', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: ok(applicationOf()) }));
    renderApp(DETAIL);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No checklist yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('records an issued NOC with its dates and number, picked not typed', async () => {
    const api = fakeApi(routes({ [`PUT ${DETAIL}/noc`]: CHANGED }));
    renderApp(DETAIL);
    fireEvent.click(await screen.findByRole('button', { name: 'Record NOC' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    chooseSegment('Issued');
    await chooseDatePreset(within(dialog).getByLabelText('Applied on'), 'Yesterday');
    await chooseDatePreset(within(dialog).getByLabelText('Issued on'), 'Today');
    fireEvent.change(within(dialog).getByLabelText('NOC number'), {
      target: { value: 'SYNTHETIC-NOC-000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save NOC' }));
    await waitFor(() =>
      expect(api.callsTo(`PUT ${DETAIL}/noc`)[0]?.body).toEqual({
        status: 'issued',
        appliedOn: addDays(todayIso(), -1),
        issuedOn: todayIso(),
        nocNumber: 'SYNTHETIC-NOC-000',
      }),
    );
  });

  it('asks for the missing fields before saving', async () => {
    const api = fakeApi(routes());
    renderApp(DETAIL);
    fireEvent.click(await screen.findByRole('button', { name: 'Record NOC' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    chooseSegment('Issued');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save NOC' }));
    expect(
      await within(dialog).findByText('Choose the day the NOC was applied for.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Write the NOC number as it is printed.')).toBeInTheDocument();
    expect(api.callsTo(`PUT ${DETAIL}/noc`)).toHaveLength(0);
  });

  it('explains why an NOC the deposit relied on cannot go back to applied', async () => {
    fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(applicationOf({ stage: 'accepted_deposit_paid', noc: ISSUED_NOC })),
        [`PUT ${DETAIL}/noc`]: apiError('conflict', [{ path: 'noc', message: 'noc_relied_on' }]),
      }),
    );
    renderApp(DETAIL);
    fireEvent.click(await screen.findByRole('button', { name: 'Update NOC' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    chooseSegment('Applied');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save NOC' }));
    expect(
      await within(dialog).findByText(/The deposit was recorded against this issued NOC/),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('explains a deposit refused by the NOC gate, citing the rule', async () => {
    fakeApi(
      routes({
        [`POST ${DETAIL}/stage`]: apiError('conflict', [
          { path: 'noc_gate', message: 'noc_not_issued' },
          { path: 'rule', message: 'np.noc-before-payment' },
        ]),
      }),
    );
    renderApp(DETAIL);
    openMenu(await screen.findByRole('button', { name: 'Move to' }, FIRST_RENDER_WAIT));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Accepted and deposit paid' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'The deposit can be recorded only after an issued NOC is recorded on this application.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Rule np.noc-before-payment')).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });
});

describe('visa case from the application', () => {
  it('opens the visa case of an application at CoE issued and goes to it', async () => {
    const api = fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(applicationOf({ stage: 'coe_issued', nextStages: [] })),
        [`POST ${DETAIL}/visa-case`]: ok({ visaCaseId: VISA_CASE_ID, studentId: STUDENT_ID }),
        [`GET /visa-cases/${VISA_CASE_ID}`]: ok(visaCaseOf()),
        [`GET /visa-cases/${VISA_CASE_ID}/history`]: page([]),
        [`GET ${VISA_STAGES_PATH}`]: ok(visaStagesOf()),
      }),
    );
    const { router } = renderApp(DETAIL);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open visa case' }, FIRST_RENDER_WAIT),
    );
    await waitFor(() => expect(api.callsTo(`POST ${DETAIL}/visa-case`)).toHaveLength(1));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/visa/${VISA_CASE_ID}`));
  });

  it('says plainly when the student already has an open case', async () => {
    fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(applicationOf({ stage: 'coe_issued', nextStages: [] })),
        [`POST ${DETAIL}/visa-case`]: apiError('conflict', [
          { path: 'visa_case', message: 'open_case_exists' },
        ]),
      }),
    );
    renderApp(DETAIL);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open visa case' }, FIRST_RENDER_WAIT),
    );
    expect(
      await screen.findByText(/This student already has an open visa case/),
    ).toBeInTheDocument();
  });

  it('links to the case once it is open, and offers no second one', async () => {
    fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          applicationOf({ stage: 'coe_issued', nextStages: [], visaCaseId: VISA_CASE_ID }),
        ),
      }),
    );
    renderApp(DETAIL);
    expect(
      await screen.findByRole('link', { name: 'Visa case' }, FIRST_RENDER_WAIT),
    ).toHaveAttribute('href', `/visa/${VISA_CASE_ID}`);
    expect(screen.queryByRole('button', { name: 'Open visa case' })).not.toBeInTheDocument();
  });

  it('offers no visa case before the CoE is issued', async () => {
    fakeApi(routes());
    renderApp(DETAIL);
    await screen.findByRole('button', { name: 'Record NOC' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Open visa case' })).not.toBeInTheDocument();
  });
});
