import { todayIso } from '@aos/ui';
import { chooseOption, chooseSegment, pickFromCombobox } from '@aos/ui/test';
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
  COMPLIANCE_LOOKUPS,
  GRIEVANCE_ID,
  GRIEVANCE_ROW,
  GRIEVANCE_STEP,
  grievanceOf,
} from '@/test/synthetic-compliance';
import {
  BRANCH_ID,
  COUNSELLOR_ID,
  first,
  illustrationIn,
  page,
  STUDENT_ID,
  STUDENT_ROW,
} from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const DETAIL = `GET /grievances/${GRIEVANCE_ID}`;
const STEPS = `GET /grievances/${GRIEVANCE_ID}/steps`;

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    ...COMPLIANCE_LOOKUPS,
    'GET /grievances': page([GRIEVANCE_ROW]),
    'GET /grievances?status=resolved': page([]),
    [DETAIL]: ok(grievanceOf()),
    [STEPS]: page([GRIEVANCE_STEP]),
    'POST /grievances': ok({ grievanceId: GRIEVANCE_ID }),
    'POST /students/search': page([STUDENT_ROW]),
    ...overrides,
  };
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('/compliance/grievances', () => {
  it('lists complaints with their status and a link to each', async () => {
    fakeApi(routes());
    renderApp('/compliance/grievances');
    const list = await screen.findByRole('list', { name: 'Grievances' }, FIRST_RENDER_WAIT);
    expect(within(list).getByRole('link', { name: 'Received 2 Dec 2026' })).toHaveAttribute(
      'href',
      `/compliance/grievances/${GRIEVANCE_ID}`,
    );
    expect(within(list).getByText('Open')).toBeInTheDocument();
    expect(within(list).getByText('Phone call, Synthetic Town Office')).toBeInTheDocument();
  });

  it('filters by status as it is chosen, and offers to show all when nothing matches', async () => {
    const api = fakeApi(routes());
    renderApp('/compliance/grievances');
    await chooseOption(await screen.findByLabelText('Status', {}, FIRST_RENDER_WAIT), 'Resolved');
    const heading = await screen.findByRole('heading', { name: 'Nothing matches this filter' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(api.callsTo('GET /grievances?status=resolved')).toHaveLength(1);
  });

  it('says what appears here when nothing is recorded, with a picture', async () => {
    fakeApi(routes({ 'GET /grievances': page([]) }));
    renderApp('/compliance/grievances');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No complaints recorded' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('tells front desk the list holds what is assigned to them', async () => {
    fakeApi(routes({ 'GET /grievances': page([]) }, sessionAs({ role: 'front_desk' })));
    renderApp('/compliance/grievances');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'No complaints assigned to you' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ 'GET /grievances': apiError('internal') }));
    renderApp('/compliance/grievances');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the loading state while the complaints load', async () => {
    fakeApi(routes({ 'GET /grievances': 'never' }));
    renderApp('/compliance/grievances');
    expect(
      await screen.findByRole('status', { name: 'Loading grievances' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });
});

describe('record a complaint', () => {
  async function openDialog(session = OWNER_SESSION, overrides: Routes = {}) {
    const api = fakeApi(routes(overrides, session));
    renderApp('/compliance/grievances');
    fireEvent.click(
      first(
        await screen.findAllByRole('button', { name: 'Record a complaint' }, FIRST_RENDER_WAIT),
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Record a complaint' });
    return { api, dialog };
  }

  it('records a complaint from a student picked by name, assigned to a colleague', async () => {
    const { api, dialog } = await openDialog();
    await pickFromCombobox(within(dialog).getByLabelText('Student'), 'Synthetic Student', 'Synth');
    await chooseOption(within(dialog).getByLabelText('Received by'), 'Phone call');
    await chooseOption(within(dialog).getByLabelText('Office'), 'Synthetic Town Office');
    fireEvent.change(within(dialog).getByLabelText('What the complaint is about'), {
      target: { value: 'Synthetic complaint text.' },
    });
    await pickFromCombobox(
      within(dialog).getByLabelText('Who will handle it'),
      /Synthetic Counsellor/,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record complaint' }));
    await waitFor(() =>
      expect(api.callsTo('POST /grievances')[0]?.body).toEqual({
        receivedOn: todayIso(),
        channel: 'phone',
        branchId: BRANCH_ID,
        complainant: { studentId: STUDENT_ID },
        summary: 'Synthetic complaint text.',
        assignedMemberId: COUNSELLOR_ID,
      }),
    );
    expect(api.callsTo('POST /students/search')[0]?.body).toMatchObject({ text: 'Synth' });
    expect(await screen.findByText('Complaint recorded')).toBeInTheDocument();
  });

  it('records a name and a contact for someone who is not a student', async () => {
    const { api, dialog } = await openDialog();
    chooseSegment('Someone else');
    await chooseOption(within(dialog).getByLabelText('Received by'), 'In person');
    await chooseOption(within(dialog).getByLabelText('Office'), 'Synthetic Town Office');
    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: 'Synthetic Parent' },
    });
    fireEvent.change(within(dialog).getByLabelText('Phone or email'), {
      target: { value: 'parent@synthetic.invalid' },
    });
    fireEvent.change(within(dialog).getByLabelText('What the complaint is about'), {
      target: { value: 'Synthetic complaint text.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record complaint' }));
    await waitFor(() =>
      expect(api.callsTo('POST /grievances')[0]?.body).toMatchObject({
        complainant: { name: 'Synthetic Parent', contact: 'parent@synthetic.invalid' },
      }),
    );
  });

  it('offers front desk a name and contact only, since they cannot search students', async () => {
    const { dialog } = await openDialog(sessionAs({ role: 'front_desk' }));
    expect(within(dialog).queryByRole('radio', { name: 'A student' })).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toBeInTheDocument();
  });

  it('says what is missing and sends nothing', async () => {
    const { api, dialog } = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record complaint' }));
    expect(await within(dialog).findByText('Choose how it was received.')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose the student by name.')).toBeInTheDocument();
    expect(within(dialog).getByText('Say what the complaint is about.')).toBeInTheDocument();
    expect(api.callsTo('POST /grievances')).toHaveLength(0);
  });

  it('explains an office or person out of reach, never the server’s words', async () => {
    const { dialog } = await openDialog(OWNER_SESSION, {
      'POST /grievances': apiError('not_found'),
    });
    chooseSegment('Someone else');
    await chooseOption(within(dialog).getByLabelText('Received by'), 'Letter');
    await chooseOption(within(dialog).getByLabelText('Office'), 'Synthetic Town Office');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Synthetic A' } });
    fireEvent.change(within(dialog).getByLabelText('Phone or email'), {
      target: { value: 'a@synthetic.invalid' },
    });
    fireEvent.change(within(dialog).getByLabelText('What the complaint is about'), {
      target: { value: 'Synthetic.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record complaint' }));
    expect(
      await within(dialog).findByText(
        'The office, student or person chosen is not one you can record against. Choose again.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });
});

describe('/compliance/grievances/[id]', () => {
  it('shows the complaint, the complainant and its steps', async () => {
    fakeApi(routes());
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Complaint received 2 Dec 2026', level: 1 },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Synthetic complaint about a late call back.')).toBeInTheDocument();
    expect(screen.getByText('parent@synthetic.invalid')).toBeInTheDocument();
    const steps = await screen.findByRole('list', { name: 'Steps' });
    expect(within(steps).getByText('Synthetic first step.')).toBeInTheDocument();
  });

  it('links a student complainant to their record without naming them', async () => {
    fakeApi(
      routes({
        [DETAIL]: ok(
          grievanceOf({
            student: { id: STUDENT_ID },
            complainantName: null,
            complainantContact: null,
          }),
        ),
      }),
    );
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    expect(
      await screen.findByRole('link', { name: 'Open the student’s record' }, FIRST_RENDER_WAIT),
    ).toHaveAttribute('href', `/students/${STUDENT_ID}`);
  });

  it('moves a complaint to in progress with a note', async () => {
    const api = fakeApi(
      routes({ [`POST /grievances/${GRIEVANCE_ID}/status`]: ok({ grievanceId: GRIEVANCE_ID }) }),
    );
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Mark in progress' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Note'), {
      target: { value: 'Called the parent back.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark in progress' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /grievances/${GRIEVANCE_ID}/status`)[0]?.body).toEqual({
        status: 'in_progress',
        note: 'Called the parent back.',
      }),
    );
    expect(await screen.findByText('Marked in progress')).toBeInTheDocument();
  });

  it('explains a refused status change and refreshes the complaint', async () => {
    const api = fakeApi(
      routes({
        [`POST /grievances/${GRIEVANCE_ID}/status`]: apiError('conflict', [
          { path: 'status', message: 'closed_to_closed' },
        ]),
      }),
    );
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close complaint' }));
    expect(
      await within(dialog).findByText(
        'This complaint has moved on since you opened it. The page has been refreshed.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo(DETAIL).length).toBeGreaterThan(1));
  });

  it('resolves a complaint with what was done', async () => {
    const api = fakeApi(
      routes({ [`POST /grievances/${GRIEVANCE_ID}/resolve`]: ok({ grievanceId: GRIEVANCE_ID }) }),
    );
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }, FIRST_RENDER_WAIT));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Resolution'), {
      target: { value: 'Apologised and booked a meeting.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /grievances/${GRIEVANCE_ID}/resolve`)[0]?.body).toEqual({
        resolution: 'Apologised and booked a meeting.',
        resolvedOn: todayIso(),
      }),
    );
  });

  it('lets the assigned person add a step but not change the status', async () => {
    const api = fakeApi(
      routes(
        { [`POST /grievances/${GRIEVANCE_ID}/steps`]: ok({ grievanceId: GRIEVANCE_ID }) },
        sessionAs({ role: 'counsellor' }),
      ),
    );
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    const field = await screen.findByLabelText('Add a step', {}, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'Synthetic step.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add step' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /grievances/${GRIEVANCE_ID}/steps`)[0]?.body).toEqual({
        text: 'Synthetic step.',
      }),
    );
  });

  it('offers no new steps on a closed complaint', async () => {
    fakeApi(routes({ [DETAIL]: ok(grievanceOf({ status: 'closed', nextStatuses: [] })) }));
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    expect(
      await screen.findByText(
        'This complaint is closed. No more steps can be added.',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Add a step')).not.toBeInTheDocument();
  });

  it('says a complaint out of reach is not available, with a picture', async () => {
    fakeApi(routes({ [DETAIL]: apiError('not_found') }));
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'This complaint is not available' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows the loading state while the complaint loads', async () => {
    fakeApi(routes({ [DETAIL]: 'never' }));
    renderApp(`/compliance/grievances/${GRIEVANCE_ID}`);
    expect(
      await screen.findByRole('status', { name: 'Loading the complaint' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });
});
