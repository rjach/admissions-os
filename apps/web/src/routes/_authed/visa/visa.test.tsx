import { todayIso } from '@aos/ui';
import { chooseDatePreset, chooseSegment, openMenu, pickFromCombobox } from '@aos/ui/test';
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
  checklistItem,
  checklistOf,
  fundsWorksheetOf,
  illustrationIn,
  LOOKUPS,
  page,
  STUDENT_ID,
  SYNTHETIC_VERSION,
  VISA_CASE_ID,
  VISA_CASE_ROW,
  VISA_STAGES_PATH,
  visaCaseOf,
  visaStagesOf,
} from '@/test/synthetic-records';

const DETAIL = `/visa-cases/${VISA_CASE_ID}`;
const CASE_PAGE = `/visa/${VISA_CASE_ID}`;
const EVIDENCE_COLUMN = '/visa-cases?stage=evidence_gathering';
const CHECKLIST = `/students/${STUDENT_ID}/checklist`;
const CHANGED = ok({ visaCaseId: VISA_CASE_ID, studentId: STUDENT_ID });
// Lazily loaded routes and panels take longer on a slow CI runner than the default wait.
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${VISA_STAGES_PATH}`]: ok(visaStagesOf({ evidence_gathering: 1 })),
    [`GET ${EVIDENCE_COLUMN}`]: page([VISA_CASE_ROW]),
    [`GET ${DETAIL}`]: ok(visaCaseOf()),
    [`GET ${DETAIL}/history`]: page([
      {
        id: 'h1',
        from: null,
        to: 'evidence_gathering',
        changedBy: { id: 'm1', name: 'Synthetic Officer' },
        at: '2026-12-05T10:00:00.000Z',
      },
    ]),
    [`GET ${CHECKLIST}`]: ok(
      checklistOf({
        items: [
          checklistItem({
            documentType: 'np.bank_statement',
            nameEn: 'Synthetic bank statement',
            status: 'approved',
            currentDocument: SYNTHETIC_VERSION,
          }),
        ],
      }),
    ),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

async function chooseMove(stageName: string) {
  openMenu(await screen.findByRole('button', { name: 'Move to' }, FIRST_RENDER_WAIT));
  fireEvent.click(await screen.findByRole('menuitem', { name: stageName }));
}

describe('visa board', () => {
  it('shows one column per stage with the pack’s names, counts and review date', async () => {
    fakeApi(routes());
    renderApp('/visa');
    const column = await screen.findByRole(
      'list',
      { name: 'Synthetic evidence gathering' },
      FIRST_RENDER_WAIT,
    );
    expect(within(column).getByRole('link', { name: 'Synthetic Student' })).toHaveAttribute(
      'href',
      CASE_PAGE,
    );
    expect(screen.getByText('Synthetic refused')).toBeInTheDocument();
    expect(screen.getByText(/version 0\.2\.0\. Next review 1 Jan 2099/)).toBeInTheDocument();
  });

  it('asks only for the columns that have cases in them', async () => {
    const api = fakeApi(routes());
    renderApp('/visa');
    await screen.findByRole('list', { name: 'Synthetic evidence gathering' }, FIRST_RENDER_WAIT);
    const columnCalls = api.calls.filter((call) => call.path.startsWith('/visa-cases?'));
    expect(columnCalls.map((call) => call.path)).toEqual([EVIDENCE_COLUMN]);
  });

  it('keeps the columns in their own scrolling strip, so a phone page does not overflow', async () => {
    fakeApi(routes());
    renderApp('/visa');
    const strip = await screen.findByRole(
      'region',
      { name: 'Visa cases by stage' },
      FIRST_RENDER_WAIT,
    );
    expect(strip).toHaveClass('overflow-x-auto');
  });

  it('shows when a reply to a request for information is due', async () => {
    fakeApi(
      routes({
        [`GET ${VISA_STAGES_PATH}`]: ok(visaStagesOf({ further_information_requested: 1 })),
        'GET /visa-cases?stage=further_information_requested': page([
          {
            ...VISA_CASE_ROW,
            stage: 'further_information_requested',
            furtherInformationDueOn: '2099-01-15',
          },
        ]),
      }),
    );
    renderApp('/visa');
    expect(
      await screen.findByText('Reply due 15 Jan 2099', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows an empty board with a picture and where cases come from', async () => {
    fakeApi(routes({ [`GET ${VISA_STAGES_PATH}`]: ok(visaStagesOf()) }));
    renderApp('/visa');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No visa cases yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(
      within(stateOf(heading)).getByRole('link', { name: 'Open applications' }),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ [`GET ${VISA_STAGES_PATH}`]: apiError('internal') }));
    renderApp('/visa');
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the board skeleton while the stages load', async () => {
    fakeApi(routes({ [`GET ${VISA_STAGES_PATH}`]: 'never' }));
    renderApp('/visa');
    expect(
      await screen.findByRole('status', { name: 'Loading visa cases' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('tells finance they have no access, without asking the API', async () => {
    const api = fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) }));
    renderApp('/visa');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo(`GET ${VISA_STAGES_PATH}`)).toHaveLength(0);
  });

  it('is in the navigation for staff who may read visa cases', async () => {
    fakeApi(routes());
    renderApp('/visa');
    expect(await screen.findByRole('link', { name: 'Visa' }, FIRST_RENDER_WAIT)).toHaveAttribute(
      'href',
      '/visa',
    );
  });
});

describe('visa case page', () => {
  it('shows the student, the stage by its pack name, the key dates and the history', async () => {
    fakeApi(routes());
    renderApp(CASE_PAGE);
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Synthetic Student: Synthetic Institute of Study' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Synthetic evidence gathering')).not.toHaveLength(0);
    expect(screen.getByText('CoE number')).toBeInTheDocument();
    const history = await screen.findByRole('list', { name: 'Stage changes' });
    expect(within(history).getByText('Opened at synthetic evidence gathering')).toBeInTheDocument();
  });

  it('shows the checklist with its pack version and review date', async () => {
    fakeApi(routes());
    renderApp(CASE_PAGE);
    expect(
      await screen.findByText(/Packs: np 0\.1\.0, review by 1 Mar 2027/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText('Synthetic bank statement')).toBeInTheDocument();
  });

  it('shows the loading state while the case loads', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: 'never' }));
    renderApp(CASE_PAGE);
    expect(
      await screen.findByRole('status', { name: 'Loading the visa case' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows a not-found state for a case outside the person’s scope', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: apiError('not_found') }));
    renderApp(CASE_PAGE);
    const heading = await screen.findByRole(
      'heading',
      { name: 'This visa case is not available' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: apiError('internal') }));
    renderApp(CASE_PAGE);
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('lists the steps still open before the file can be signed off', async () => {
    fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(visaCaseOf({ lodgeGates: ['oshc_missing', 'funds_shortfall'] })),
      }),
    );
    renderApp(CASE_PAGE);
    expect(
      await screen.findByText('No OSHC policy is recorded.', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The evidence on the saved funds worksheet is less than the amounts required.',
      ),
    ).toBeInTheDocument();
  });

  it('explains a sign-off refused for closed gates, each with its fix', async () => {
    fakeApi(
      routes({
        [`POST ${DETAIL}/stage`]: apiError('conflict', [
          { path: 'visa_gate', message: 'file_approval_missing' },
          { path: 'visa_gate', message: 'funds_worksheet_missing' },
        ]),
      }),
    );
    renderApp(CASE_PAGE);
    await chooseMove('Synthetic ready to lodge');
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('The student’s documents file is not approved.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('No funds worksheet is saved.')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open the documents' })).toHaveAttribute(
      'href',
      `/students/${STUDENT_ID}/documents`,
    );
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('moves between preparation stages without asking for anything', async () => {
    const api = fakeApi(routes({ [`POST ${DETAIL}/stage`]: CHANGED }));
    renderApp(CASE_PAGE);
    await chooseMove('Synthetic OSHC arranged');
    await waitFor(() =>
      expect(api.callsTo(`POST ${DETAIL}/stage`)[0]?.body).toEqual({ stage: 'oshc_arranged' }),
    );
  });

  it('asks for the lodgement date and reference when the case is first lodged', async () => {
    const api = fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          visaCaseOf({ stage: 'ready_to_lodge', nextStages: ['lodged', 'withdrawn'] }),
        ),
        [`POST ${DETAIL}/stage`]: CHANGED,
      }),
    );
    renderApp(CASE_PAGE);
    await chooseMove('Synthetic lodged');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to synthetic lodged' }));
    expect(await within(dialog).findByText('Choose a day on or before today.')).toBeInTheDocument();
    expect(api.callsTo(`POST ${DETAIL}/stage`)).toHaveLength(0);
    await chooseDatePreset(within(dialog).getByLabelText('Lodged on'), 'Today');
    fireEvent.change(within(dialog).getByLabelText('Lodgement reference'), {
      target: { value: 'SYNTHETIC-TRN-000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to synthetic lodged' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${DETAIL}/stage`)[0]?.body).toEqual({
        stage: 'lodged',
        lodgement: { lodgedOn: todayIso(), reference: 'SYNTHETIC-TRN-000' },
      }),
    );
  });

  it('asks for the deadline of a request for further information', async () => {
    const api = fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          visaCaseOf({
            stage: 'lodged',
            lodgement: { lodgedOn: '2026-12-01', reference: 'SYNTHETIC-TRN-000' },
            nextStages: ['further_information_requested', 'granted', 'refused', 'withdrawn'],
          }),
        ),
        [`POST ${DETAIL}/stage`]: CHANGED,
      }),
    );
    renderApp(CASE_PAGE);
    await chooseMove('Synthetic further information');
    const dialog = await screen.findByRole('dialog');
    await chooseDatePreset(within(dialog).getByLabelText('Reply due on'), 'In 14 days');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Move to synthetic further information' }),
    );
    await waitFor(() =>
      expect(api.callsTo(`POST ${DETAIL}/stage`)[0]?.body).toMatchObject({
        stage: 'further_information_requested',
        dueOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown,
      }),
    );
  });

  it('records a grant with its dates and conditions', async () => {
    const api = fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          visaCaseOf({
            stage: 'lodged',
            lodgement: { lodgedOn: '2026-12-01', reference: 'SYNTHETIC-TRN-000' },
            nextStages: ['granted', 'refused'],
          }),
        ),
        [`POST ${DETAIL}/stage`]: CHANGED,
      }),
    );
    renderApp(CASE_PAGE);
    await chooseMove('Synthetic granted');
    const dialog = await screen.findByRole('dialog');
    await chooseDatePreset(within(dialog).getByLabelText('Granted on'), 'Today');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to synthetic granted' }));
    expect(await within(dialog).findByText('Choose the day the visa expires.')).toBeInTheDocument();
    expect(api.callsTo(`POST ${DETAIL}/stage`)).toHaveLength(0);
  });

  it('records a refusal with its date and the categories chosen', async () => {
    const api = fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          visaCaseOf({
            stage: 'lodged',
            lodgement: { lodgedOn: '2026-12-01', reference: 'SYNTHETIC-TRN-000' },
            nextStages: ['granted', 'refused'],
          }),
        ),
        [`POST ${DETAIL}/stage`]: CHANGED,
      }),
    );
    renderApp(CASE_PAGE);
    await chooseMove('Synthetic refused');
    const dialog = await screen.findByRole('dialog');
    await chooseDatePreset(within(dialog).getByLabelText('Decided on'), 'Today');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to synthetic refused' }));
    expect(await within(dialog).findByText('Choose at least one category.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Financial capacity' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Documents' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to synthetic refused' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${DETAIL}/stage`)[0]?.body).toEqual({
        stage: 'refused',
        decidedOn: todayIso(),
        categories: ['financial_capacity', 'documents'],
      }),
    );
  });

  it('shows the health examination only after a logged reveal', async () => {
    const api = fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(visaCaseOf({ healthExamination: { isSet: true } })),
        [`POST ${DETAIL}/reveal/health-examination`]: ok({
          visaCaseId: VISA_CASE_ID,
          healthExamination: { examinedOn: '2026-11-20', reference: 'SYNTHETIC-HAP-000' },
        }),
      }),
    );
    renderApp(CASE_PAGE);
    const show = await screen.findByRole(
      'button',
      { name: 'Show the health examination' },
      FIRST_RENDER_WAIT,
    );
    expect(screen.queryByText(/SYNTHETIC-HAP-000/)).not.toBeInTheDocument();
    fireEvent.click(show);
    expect(await screen.findByText('20 Nov 2026, reference SYNTHETIC-HAP-000')).toBeInTheDocument();
    expect(api.callsTo(`POST ${DETAIL}/reveal/health-examination`)).toHaveLength(1);
  });

  it('records the biometrics date from the Record menu', async () => {
    const api = fakeApi(routes({ [`PATCH ${DETAIL}`]: CHANGED }));
    renderApp(CASE_PAGE);
    openMenu(await screen.findByRole('button', { name: 'Record' }, FIRST_RENDER_WAIT));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Biometrics' }));
    const dialog = await screen.findByRole('dialog');
    await chooseDatePreset(within(dialog).getByLabelText('Biometrics given on'), 'Today');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.callsTo(`PATCH ${DETAIL}`)[0]?.body).toEqual({ biometricsOn: todayIso() }),
    );
  });
});

describe('funds worksheet', () => {
  const READ = `POST ${DETAIL}/funds-worksheet/read`;
  const SAVE = `PUT ${DETAIL}/funds-worksheet`;

  async function showWorksheet() {
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show funds worksheet' }, FIRST_RENDER_WAIT),
    );
    await screen.findByRole('list', { name: 'Required amounts' });
  }

  it('reads nothing until the person asks, since every read is audited', async () => {
    const api = fakeApi(routes({ [READ]: ok(fundsWorksheetOf()) }));
    renderApp(CASE_PAGE);
    await screen.findByRole('button', { name: 'Show funds worksheet' }, FIRST_RENDER_WAIT);
    expect(api.callsTo(READ)).toHaveLength(0);
  });

  it('shows each pack figure with its sources, date and confidence, and the family rule', async () => {
    fakeApi(routes({ [READ]: ok(fundsWorksheetOf()) }));
    renderApp(CASE_PAGE);
    await showWorksheet();
    const required = screen.getByRole('list', { name: 'Required amounts' });
    expect(within(required).getAllByText('AUD 20,000.00')).not.toHaveLength(0);
    expect(
      within(required).getByText(
        /AUD 20,000\.00 a year\. Sources SYN-1, retrieved 1 Dec 2026\. High confidence/,
      ),
    ).toBeInTheDocument();
    expect(
      within(required).getAllByText('Check the official site for the current figure.'),
    ).toHaveLength(3);
    expect(
      within(required).getByText('Family members: rule au.family.include'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /assists a person’s review\. It compares amounts a person entered; it does not verify the documents/,
      ),
    ).toBeInTheDocument();
  });

  it('shows the shortfall in neutral words and saves amounts as integer minor units', async () => {
    const api = fakeApi(
      routes({
        [READ]: ok(fundsWorksheetOf()),
        [SAVE]: ok({ visaCaseId: VISA_CASE_ID, status: 'shortfall' }),
      }),
    );
    renderApp(CASE_PAGE);
    await showWorksheet();
    fireEvent.change(screen.getByLabelText('Tuition (AUD)'), { target: { value: '15,000.50' } });
    fireEvent.change(screen.getByLabelText('Travel (AUD)'), { target: { value: '2000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add an evidence line' }));
    await pickFromCombobox(screen.getByLabelText('Document 1'), /Synthetic bank statement/);
    fireEvent.change(screen.getByLabelText('Amount 1'), { target: { value: '30000' } });
    chooseSegment('AUD');
    expect(
      await screen.findByText(
        'The evidence entered is AUD 7,000.50 less than the amounts required by the pack figures and the amounts entered.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save worksheet' }));
    await waitFor(() =>
      expect(api.callsTo(SAVE)[0]?.body).toEqual({
        partnerCount: 0,
        childCount: 0,
        tuitionFirstYearAudMinor: 1_500_050,
        travelAudMinor: 200_000,
        evidence: [{ documentId: SYNTHETIC_VERSION.id, amountMinor: 3_000_000, currency: 'AUD' }],
      }),
    );
  });

  it('asks for the rate when evidence is in NPR, and saves it as paisa per AUD', async () => {
    const api = fakeApi(
      routes({
        [READ]: ok(fundsWorksheetOf()),
        [SAVE]: ok({ visaCaseId: VISA_CASE_ID, status: 'covered' }),
      }),
    );
    renderApp(CASE_PAGE);
    await showWorksheet();
    fireEvent.change(screen.getByLabelText('Tuition (AUD)'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Travel (AUD)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add an evidence line' }));
    await pickFromCombobox(screen.getByLabelText('Document 1'), /Synthetic bank statement/);
    fireEvent.change(screen.getByLabelText('Amount 1'), { target: { value: '30,00,000' } });
    expect(
      await screen.findByText(/Enter the NPR to AUD rate to compare the NPR evidence/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save worksheet' }));
    expect(
      await screen.findByText('Enter how many NPR one AUD buys, such as 100.25.'),
    ).toBeInTheDocument();
    expect(api.callsTo(SAVE)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('NPR for 1 AUD'), { target: { value: '100' } });
    await chooseDatePreset(screen.getByLabelText('Rate read on'), 'Today');
    expect(await screen.findByText(/is not less than the amounts required/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save worksheet' }));
    await waitFor(() =>
      expect(api.callsTo(SAVE)[0]?.body).toMatchObject({
        evidence: [{ documentId: SYNTHETIC_VERSION.id, amountMinor: 300_000_000, currency: 'NPR' }],
        exchangeRate: { nprMinorPerAud: 10_000, ratedOn: todayIso() },
      }),
    );
  });

  it('keeps the saved worksheet read-only once the file is lodged', async () => {
    fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          visaCaseOf({
            stage: 'lodged',
            lodgement: { lodgedOn: '2026-12-01', reference: 'SYNTHETIC-TRN-000' },
            nextStages: [],
          }),
        ),
        [READ]: ok(fundsWorksheetOf()),
      }),
    );
    renderApp(CASE_PAGE);
    await showWorksheet();
    expect(screen.queryByRole('button', { name: 'Save worksheet' })).not.toBeInTheDocument();
    expect(screen.getByText(/This worksheet cannot change at this stage/)).toBeInTheDocument();
  });

  it('shows a failed read with a picture and a retry', async () => {
    fakeApi(routes({ [READ]: apiError('internal') }));
    renderApp(CASE_PAGE);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show funds worksheet' }, FIRST_RENDER_WAIT),
    );
    const heading = await screen.findByRole('heading', { name: 'Something went wrong' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });
});
