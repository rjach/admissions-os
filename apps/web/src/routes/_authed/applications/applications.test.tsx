import { openMenu, pickFromCombobox } from '@aos/ui/test';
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
import { upcomingMonths } from '@/lib/format';
import { renderApp } from '@/test/render-app';
import {
  APPLICATION_ID,
  APPLICATION_ROW,
  applicationOf,
  illustrationIn,
  LOOKUPS,
  page,
  PROVIDER_ID,
  providerRowOf,
  STAGES_PATH,
  stagesOf,
  STUDENT_ID,
  STUDENT_ROW,
} from '@/test/synthetic-records';

const DETAIL = `/applications/${APPLICATION_ID}`;
const PREPARING_COLUMN = '/applications?stage=preparing';

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STAGES_PATH}`]: ok(stagesOf({ preparing: 1 })),
    [`GET ${PREPARING_COLUMN}`]: page([APPLICATION_ROW]),
    'GET /providers?limit=100': page([providerRowOf()]),
    'GET /students': page([{ ...STUDENT_ROW, stage: 'applications' }]),
    [`GET ${DETAIL}`]: ok(applicationOf()),
    [`GET ${DETAIL}/history`]: page([
      {
        id: 'h1',
        from: null,
        to: 'preparing',
        changedBy: { id: 'm1', name: 'Synthetic Counsellor' },
        at: '2026-12-02T10:00:00.000Z',
      },
    ]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('applications board', () => {
  it('shows one column per stage with the pack’s names, counts and review date', async () => {
    fakeApi(routes());
    renderApp('/applications');
    const column = await screen.findByRole('list', { name: 'Synthetic preparing' });
    expect(within(column).getByRole('link', { name: 'Synthetic Student' })).toHaveAttribute(
      'href',
      DETAIL,
    );
    expect(screen.getByText('Synthetic submitted')).toBeInTheDocument();
    expect(screen.getByText(/version 0\.1\.0\. Next review 1 Jan 2099/)).toBeInTheDocument();
    expect(screen.queryByText('Pack past its review date')).not.toBeInTheDocument();
  });

  it('asks only for the columns that have applications in them', async () => {
    const api = fakeApi(routes());
    renderApp('/applications');
    await screen.findByRole('list', { name: 'Synthetic preparing' });
    const columnCalls = api.calls.filter(
      (call) => call.method === 'GET' && call.path.startsWith('/applications?'),
    );
    expect(columnCalls.map((call) => call.path)).toEqual([PREPARING_COLUMN]);
  });

  it('marks a pack that is past its review date', async () => {
    fakeApi(routes({ [`GET ${STAGES_PATH}`]: ok(stagesOf({ preparing: 1 }, '2020-01-01')) }));
    renderApp('/applications');
    expect(await screen.findByText('Pack past its review date')).toBeInTheDocument();
  });

  it('keeps the columns in their own scrolling strip, not the page', async () => {
    fakeApi(routes());
    renderApp('/applications');
    const strip = await screen.findByRole('region', { name: 'Applications by stage' });
    expect(strip).toHaveClass('overflow-x-auto');
  });

  it('asks every column again with the provider filter, since the counts ignore it', async () => {
    const filtered = `/applications?stage=submitted&providerId=${PROVIDER_ID}`;
    const api = fakeApi(routes());
    renderApp(`/applications?providerId=${PROVIDER_ID}`);
    await waitFor(() => expect(api.callsTo(`GET ${filtered}`)).toHaveLength(1));
  });

  it('shows an empty board with a picture and the way to start an application', async () => {
    fakeApi(routes({ [`GET ${STAGES_PATH}`]: ok(stagesOf()) }));
    renderApp('/applications');
    const heading = await screen.findByRole('heading', { name: 'No applications yet' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(
      within(stateOf(heading)).getByRole('button', { name: 'New application' }),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ [`GET ${STAGES_PATH}`]: apiError('internal') }));
    renderApp('/applications');
    const heading = await screen.findByRole('heading', { name: 'Something went wrong' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('lets a column that failed try again on its own', async () => {
    const api = fakeApi(routes({ [`GET ${PREPARING_COLUMN}`]: apiError('internal') }));
    renderApp('/applications');
    expect(await screen.findByText('Could not load this column.')).toBeInTheDocument();
    api.answer(`GET ${PREPARING_COLUMN}`, page([APPLICATION_ROW]));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Synthetic preparing' })).toBeInTheDocument();
  });

  it('tells finance they have no access, without asking the API', async () => {
    const api = fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) }));
    renderApp('/applications');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo(`GET ${STAGES_PATH}`)).toHaveLength(0);
  });

  it('starts an application by picking the student and provider by name', async () => {
    const api = fakeApi(
      routes({
        [`POST /students/${STUDENT_ID}/applications`]: ok({
          applicationId: APPLICATION_ID,
          studentId: STUDENT_ID,
        }),
      }),
    );
    const { router } = renderApp('/applications');
    await screen.findByRole('list', { name: 'Synthetic preparing' });
    fireEvent.click(screen.getByRole('button', { name: 'New application' }));
    const dialog = await screen.findByRole('dialog');
    await pickFromCombobox(within(dialog).getByLabelText('Student'), /Synthetic Student/);
    await pickFromCombobox(
      within(dialog).getByLabelText('Provider'),
      /Synthetic Institute of Study/,
    );
    fireEvent.change(within(dialog).getByLabelText('Course'), {
      target: { value: 'Synthetic Master of Testing' },
    });
    const [thisMonth] = upcomingMonths(1, new Date());
    if (!thisMonth) throw new Error('Expected this month to be offered');
    await pickFromCombobox(within(dialog).getByLabelText('Intake'), thisMonth.label);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start application' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /students/${STUDENT_ID}/applications`)[0]?.body).toMatchObject({
        providerId: PROVIDER_ID,
        courseName: 'Synthetic Master of Testing',
        intake: thisMonth.value,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(DETAIL));
  });

  it('asks for the missing choices before starting an application', async () => {
    const api = fakeApi(routes());
    renderApp('/applications');
    await screen.findByRole('list', { name: 'Synthetic preparing' });
    fireEvent.click(screen.getByRole('button', { name: 'New application' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start application' }));
    expect(await within(dialog).findByText('Choose the student.')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose the provider.')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose the month the course starts.')).toBeInTheDocument();
    expect(api.calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });
});

describe('application record', () => {
  it('shows the details, the stage by its pack name and the history', async () => {
    fakeApi(routes());
    renderApp(DETAIL);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Synthetic Student: Synthetic Institute of Study',
      }),
    ).toBeInTheDocument();
    expect(await screen.findAllByText('Synthetic preparing')).not.toHaveLength(0);
    const history = await screen.findByRole('list', { name: 'Stage changes' });
    expect(within(history).getByText('Started as synthetic preparing')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Application pack' })).toHaveAttribute(
      'href',
      `${DETAIL}/pack`,
    );
  });

  it('records a stage and refreshes the record', async () => {
    const api = fakeApi(
      routes({
        [`POST ${DETAIL}/stage`]: ok({ applicationId: APPLICATION_ID, studentId: STUDENT_ID }),
      }),
    );
    renderApp(DETAIL);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Synthetic submitted' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${DETAIL}/stage`)[0]?.body).toEqual({ stage: 'submitted' }),
    );
    await waitFor(() => expect(api.callsTo(`GET ${DETAIL}`).length).toBeGreaterThan(1));
  });

  it.each([
    ['registration_out_of_date', /registration check is more than 30 days old/],
    ['agreement_missing', 'No agreement with this provider is recorded.'],
    ['provider_archived', 'This provider is archived.'],
  ])('explains a submission refused for %s, with the fix', async (gate, text) => {
    fakeApi(
      routes({
        [`POST ${DETAIL}/stage`]: apiError('conflict', [{ path: 'provider_gate', message: gate }]),
      }),
    );
    renderApp(DETAIL);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Synthetic submitted' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(text)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open the provider' })).toHaveAttribute(
      'href',
      `/providers/${PROVIDER_ID}`,
    );
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('warns before submitting when the provider is not open', async () => {
    fakeApi(
      routes({ [`GET ${DETAIL}`]: ok(applicationOf({ providerGates: ['agreement_missing'] })) }),
    );
    renderApp(DETAIL);
    expect(
      await screen.findByText(/cannot be recorded as submitted until the provider is open/),
    ).toBeInTheDocument();
  });

  it('asks before withdrawing, naming what it means', async () => {
    fakeApi(routes());
    renderApp(DETAIL);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Withdrawn' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Only a manager can reopen it/)).toBeInTheDocument();
  });

  it('records the provider’s application ID', async () => {
    const api = fakeApi(
      routes({ [`PATCH ${DETAIL}`]: ok({ applicationId: APPLICATION_ID, studentId: STUDENT_ID }) }),
    );
    renderApp(DETAIL);
    openMenu(await screen.findByRole('button', { name: 'Manage this application' }));
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Edit course, intake or reference' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Provider’s application ID'), {
      target: { value: 'SYNTH-APP-000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(api.callsTo(`PATCH ${DETAIL}`)[0]?.body).toEqual({
        externalReference: 'SYNTH-APP-000',
      }),
    );
  });

  it('shows a not-found state for an application outside the person’s scope', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: apiError('not_found') }));
    renderApp(DETAIL);
    const heading = await screen.findByRole('heading', {
      name: 'This application is not available',
    });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows an empty history with a picture', async () => {
    fakeApi(routes({ [`GET ${DETAIL}/history`]: page([]) }));
    renderApp(DETAIL);
    const heading = await screen.findByRole('heading', { name: 'No stage changes yet' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });
});
