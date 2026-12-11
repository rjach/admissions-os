import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ORGANISATION_SUSPENDED_MESSAGE } from '@aos/shared';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { BRANCH_ID, LOOKUPS, page, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

const SESSION = { 'GET /auth/session': ok(OWNER_SESSION), ...LOOKUPS };

describe('new student screen', () => {
  it('adds a student with a date of birth and a passport number, then opens them', async () => {
    const api = fakeApi({
      ...SESSION,
      'POST /students': ok({ studentId: STUDENT_ID }),
      [`GET /students/${STUDENT_ID}`]: ok(STUDENT),
      [`GET /tasks?studentId=${STUDENT_ID}&state=open`]: page([]),
    });
    const { router } = renderApp('/students/new');
    fireEvent.change(await screen.findByLabelText('Full name'), {
      target: { value: 'Synthetic Student' },
    });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+977 000 000 0001' } });
    await chooseOption(screen.getByLabelText('Branch'), 'Synthetic Town Office');
    await chooseOption(screen.getByRole('combobox', { name: 'Day' }), '9');
    await chooseOption(screen.getByRole('combobox', { name: 'Month' }), 'March');
    await chooseOption(screen.getByRole('combobox', { name: 'Year' }), '2004');
    fireEvent.change(screen.getByLabelText('Passport number'), {
      target: { value: 'synthetic-000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Student' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/students/${STUDENT_ID}`);
    expect(api.callsTo('POST /students')[0]?.body).toEqual({
      fullName: 'Synthetic Student',
      phone: '+977 000 000 0001',
      preferredLanguage: 'en',
      branchId: BRANCH_ID,
      destinationCountry: 'AU',
      dateOfBirth: '2004-03-09',
      passportNumber: 'synthetic-000',
    });
  }, 10_000);

  it('says the organisation is suspended instead of blaming the connection', async () => {
    fakeApi({ ...SESSION, 'POST /students': apiError('organisation_suspended') });
    renderApp('/students/new');
    fireEvent.change(await screen.findByLabelText('Full name'), {
      target: { value: 'Synthetic Student' },
    });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+977 000 000 0001' } });
    await chooseOption(screen.getByLabelText('Branch'), 'Synthetic Town Office');
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));

    expect((await screen.findAllByText(ORGANISATION_SUSPENDED_MESSAGE)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Check your connection/)).not.toBeInTheDocument();
  });

  it('refuses half a date of birth and sends nothing', async () => {
    const api = fakeApi(SESSION);
    renderApp('/students/new');
    fireEvent.change(await screen.findByLabelText('Full name'), {
      target: { value: 'Synthetic Student' },
    });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+977 000 000 0001' } });
    await chooseOption(screen.getByLabelText('Branch'), 'Synthetic Town Office');
    await chooseOption(screen.getByRole('combobox', { name: 'Year' }), '2004');
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    expect(
      screen.getByText('Choose the day, month and year, or none of them.'),
    ).toBeInTheDocument();
    expect(api.callsTo('POST /students')).toHaveLength(0);
  });

  it('shows the no-access state to a documentation officer', async () => {
    fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'documentation_officer' })) });
    renderApp('/students/new');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });
});
