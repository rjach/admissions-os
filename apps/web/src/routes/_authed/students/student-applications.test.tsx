import { pickFromCombobox } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { upcomingMonths } from '@/lib/format';
import { apiError, fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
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
  STUDENT,
  STUDENT_ID,
} from '@/test/synthetic-records';

const STUDENT_PATH = `/students/${STUDENT_ID}`;
const PATH = `${STUDENT_PATH}/applications`;
const OPEN_STUDENT = {
  ...STUDENT,
  stage: 'applications',
  nextStages: ['documents', 'enrolment', 'withdrawn'],
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STUDENT_PATH}`]: ok(OPEN_STUDENT),
    [`GET ${STAGES_PATH}`]: ok(stagesOf()),
    [`GET ${PATH}`]: page([APPLICATION_ROW]),
    'GET /providers?limit=100': page([providerRowOf()]),
    [`GET /applications/${APPLICATION_ID}`]: ok(applicationOf()),
    [`GET /applications/${APPLICATION_ID}/history`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

async function fillNewApplication() {
  fireEvent.click(await screen.findByRole('button', { name: 'New application' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryByLabelText('Student')).not.toBeInTheDocument();
  await pickFromCombobox(within(dialog).getByLabelText('Provider'), /Synthetic Institute/);
  fireEvent.change(within(dialog).getByLabelText('Course'), {
    target: { value: 'Synthetic Master of Testing' },
  });
  const [thisMonth] = upcomingMonths(1, new Date());
  if (!thisMonth) throw new Error('Expected this month to be offered');
  await pickFromCombobox(within(dialog).getByLabelText('Intake'), thisMonth.label);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Start application' }));
  return dialog;
}

describe('student applications tab', () => {
  it('lists the student’s applications with their stage from the pack', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const list = await screen.findByRole('list', { name: 'Applications' });
    expect(
      within(list).getByRole('link', { name: 'Synthetic Institute of Study' }),
    ).toHaveAttribute('href', `/applications/${APPLICATION_ID}`);
    expect(await within(list).findByText('Synthetic preparing')).toBeInTheDocument();
  });

  it('shows an empty state with a picture and the way to start one', async () => {
    fakeApi(routes({ [`GET ${PATH}`]: page([]) }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'No applications yet' });
    const state = heading.closest('[role="status"]');
    expect(illustrationIn(state)).not.toBeNull();
    expect(screen.getAllByRole('button', { name: 'New application' })).toHaveLength(2);
  });

  it('offers no new application before the student reaches the applications stage', async () => {
    fakeApi(routes({ [`GET ${STUDENT_PATH}`]: ok(STUDENT), [`GET ${PATH}`]: page([]) }));
    renderApp(PATH);
    expect(
      await screen.findByText(/can be started when the student reaches the applications/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    fakeApi(routes({ [`GET ${PATH}`]: apiError('internal') }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'Something went wrong' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('starts an application for this student', async () => {
    const api = fakeApi(
      routes({
        [`POST ${PATH}`]: ok({ applicationId: APPLICATION_ID, studentId: STUDENT_ID }),
      }),
    );
    const { router } = renderApp(PATH);
    await fillNewApplication();
    await waitFor(() =>
      expect(api.callsTo(`POST ${PATH}`)[0]?.body).toMatchObject({ providerId: PROVIDER_ID }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/applications/${APPLICATION_ID}`),
    );
  });

  it('explains a refusal for the student’s gates and the provider’s, with the way to each', async () => {
    fakeApi(
      routes({
        [`POST ${PATH}`]: apiError('conflict', [
          { path: 'gate', message: 'file_approval' },
          { path: 'provider_gate', message: 'agreement_not_in_force' },
        ]),
      }),
    );
    renderApp(PATH);
    const dialog = await fillNewApplication();
    const alert = await within(dialog).findByRole('alert');
    expect(
      within(alert).getByText('The documents file must be approved first.'),
    ).toBeInTheDocument();
    expect(
      within(alert).getByText('The agreement with this provider is not in force today.'),
    ).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: 'Open the documents' })).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: 'Open the provider' })).toBeInTheDocument();
  });

  it('explains a refusal for the student’s stage', async () => {
    fakeApi(
      routes({
        [`POST ${PATH}`]: apiError('conflict', [{ path: 'student_stage', message: 'documents' }]),
      }),
    );
    renderApp(PATH);
    const dialog = await fillNewApplication();
    expect(
      await within(dialog).findByText(/only when the student is at the applications or enrolment/),
    ).toBeInTheDocument();
  });
});
