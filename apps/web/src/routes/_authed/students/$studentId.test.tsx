import { SUPPORT_READ_ONLY_MESSAGE } from '@aos/shared';
import { openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { illustrationIn, LOOKUPS, page, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

const PATH = `/students/${STUDENT_ID}`;
const SYNTHETIC_DATE_OF_BIRTH = '2004-03-09';

function studentRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${PATH}`]: ok(STUDENT),
    [`GET /tasks?studentId=${STUDENT_ID}&state=open`]: page([]),
    [`GET ${PATH}/timeline`]: page([]),
    [`GET ${PATH}/agreements`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('student record', () => {
  it('shows the overview with the tabs from the product map', async () => {
    fakeApi(studentRoutes());
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Student' }),
    ).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Student record' })).getAllByRole(
      'link',
    );
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Overview',
      'Profile',
      'Documents',
      'Applications',
      'Visa',
      'Money',
      'Messages',
      'Portal',
      'Timeline',
    ]);
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('heading', { name: 'No open tasks' })).toBeInTheDocument();
  });

  it('shows a not-found state for a student outside the person’s scope', async () => {
    fakeApi(studentRoutes({ [`GET ${PATH}`]: apiError('not_found') }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'This student is not available' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('masks the date of birth until asked, then shows it and can hide it again', async () => {
    const api = fakeApi(
      studentRoutes({
        [`POST ${PATH}/reveal/date-of-birth`]: ok({
          studentId: STUDENT_ID,
          field: 'dateOfBirth',
          value: SYNTHETIC_DATE_OF_BIRTH,
        }),
      }),
    );
    renderApp(`${PATH}/profile`);
    const show = await screen.findByRole('button', { name: 'Show the date of birth' });
    expect(screen.queryByText('9 Mar 2004')).not.toBeInTheDocument();
    expect(api.callsTo(`POST ${PATH}/reveal/date-of-birth`)).toHaveLength(0);

    fireEvent.click(show);
    expect(await screen.findByText('9 Mar 2004')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the date of birth' }));
    await waitFor(() => expect(screen.queryByText('9 Mar 2004')).not.toBeInTheDocument());
    expect(api.callsTo(`POST ${PATH}/reveal/date-of-birth`)).toHaveLength(1);
  });

  it('says a passport number is not recorded, with nothing to reveal', async () => {
    fakeApi(studentRoutes());
    renderApp(`${PATH}/profile`);
    await screen.findByRole('heading', { name: 'Identity' });
    expect(
      screen.queryByRole('button', { name: 'Show the passport number' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
  });

  it('shows the timeline, with stage moves and notes', async () => {
    fakeApi(
      studentRoutes({
        [`GET ${PATH}/timeline`]: page([
          {
            kind: 'stage_change',
            id: '00000000000000000000f002',
            at: '2026-12-02T10:00:00.000Z',
            actor: { kind: 'member', member: { id: 'm1', name: 'Synthetic Counsellor' } },
            from: 'onboarding',
            to: 'documents',
          },
          {
            kind: 'event',
            id: '00000000000000000000f003',
            at: '2026-12-01T10:00:00.000Z',
            actor: { kind: 'platform_support', member: null },
            action: 'student.reveal_date_of_birth',
          },
        ]),
      }),
    );
    renderApp(`${PATH}/timeline`);
    expect(await screen.findByText('Moved the student from')).toBeInTheDocument();
    expect(screen.getByText('Viewed the date of birth')).toBeInTheDocument();
    expect(screen.getByText('Admissions OS support')).toBeInTheDocument();
  });

  it('adds a record of advice from the timeline', async () => {
    const api = fakeApi(studentRoutes({ [`POST ${PATH}/notes`]: ok({ noteId: 'n1' }) }));
    renderApp(`${PATH}/timeline`);
    fireEvent.click(await screen.findByRole('radio', { name: 'Advice given' }));
    fireEvent.change(screen.getByLabelText('Advice given'), {
      target: { value: 'Synthetic advice: compare two courses.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.callsTo(`POST ${PATH}/notes`)).toHaveLength(1));
    expect(api.callsTo(`POST ${PATH}/notes`)[0]?.body).toEqual({
      kind: 'advice',
      text: 'Synthetic advice: compare two courses.',
    });
  });

  it('tells a support session the note was refused because access is read only', async () => {
    fakeApi(studentRoutes({ [`POST ${PATH}/notes`]: apiError('support_read_only') }));
    renderApp(`${PATH}/timeline`);
    fireEvent.change(await screen.findByLabelText('Note'), {
      target: { value: 'Synthetic note.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findAllByText(SUPPORT_READ_ONLY_MESSAGE)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Could not save the note. Try again.')).not.toBeInTheDocument();
  });

  it('names portal actions on the timeline', async () => {
    fakeApi(
      studentRoutes({
        [`GET ${PATH}/timeline`]: page([
          {
            kind: 'event',
            id: '00000000000000000000f004',
            at: '2026-12-03T10:00:00.000Z',
            actor: { kind: 'student', member: null },
            action: 'consent.give',
          },
        ]),
      }),
    );
    renderApp(`${PATH}/timeline`);
    expect(await screen.findByText('Gave consent in the portal')).toBeInTheDocument();
    expect(screen.getByText('Student portal')).toBeInTheDocument();
  });

  it('explains a move refused for missing consent, with the way to record it', async () => {
    fakeApi(
      studentRoutes({
        [`GET ${PATH}`]: ok({
          ...STUDENT,
          stage: 'onboarding',
          nextStages: ['documents', 'withdrawn'],
        }),
        [`POST ${PATH}/stage`]: apiError('conflict', [
          { path: 'gate', message: 'current_consent' },
        ]),
      }),
    );
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Documents' }));
    const dialog = await screen.findByRole('dialog', { name: 'This move needs a step first' });
    expect(
      within(dialog).getByText(/The student or their guardian must give consent first/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open portal and consent' })).toHaveAttribute(
      'href',
      `${PATH}/portal`,
    );
  });

  it('explains a move refused for a missing signed agreement, with the way to it', async () => {
    fakeApi(
      studentRoutes({
        [`GET ${PATH}`]: ok({
          ...STUDENT,
          stage: 'onboarding',
          nextStages: ['documents', 'withdrawn'],
        }),
        [`POST ${PATH}/stage`]: apiError('conflict', [
          { path: 'gate', message: 'signed_agreement' },
        ]),
      }),
    );
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Documents' }));
    const dialog = await screen.findByRole('dialog', { name: 'This move needs a step first' });
    expect(
      within(dialog).getByText('The service agreement must be signed first.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('link', { name: 'Open the service agreement' }),
    ).toHaveAttribute('href', `${PATH}/agreement`);
  });

  it('shows where the service agreement stands on the overview', async () => {
    fakeApi(studentRoutes());
    renderApp(PATH);
    expect(
      await screen.findByText(/Not generated yet\. A signed agreement is needed/),
    ).toBeInTheDocument();
  });

  it('asks before withdrawing a student', async () => {
    const api = fakeApi(studentRoutes({ [`POST ${PATH}/stage`]: ok({ studentId: STUDENT_ID }) }));
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Withdrawn' }));
    const confirmation = await screen.findByRole('alertdialog');
    expect(api.callsTo(`POST ${PATH}/stage`)).toHaveLength(0);
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Move to withdrawn' }));
    await waitFor(() => expect(api.callsTo(`POST ${PATH}/stage`)).toHaveLength(1));
    expect(api.callsTo(`POST ${PATH}/stage`)[0]?.body).toEqual({ stage: 'withdrawn' });
  });

  it('shows the no-access state to finance', async () => {
    fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) });
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });
});
