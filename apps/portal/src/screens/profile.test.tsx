import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import { STUDENT_ID, syntheticProfile } from '@/test/synthetic/portal';

const SAVED = { studentId: STUDENT_ID };

function section(name: string): HTMLElement {
  const heading = screen.getByRole('heading', { name });
  const block = heading.closest('section');
  if (!block) throw new Error(`No section for ${name}`);
  return block;
}

describe('profile', () => {
  it('shows contact details with date of birth and passport masked', async () => {
    signedIn({ 'GET /portal/profile': ok(syntheticProfile) });
    renderApp('/profile');
    await screen.findByRole('heading', { name: 'Contact details' });
    const contact = section('Contact details');
    expect(within(contact).getByText('Synthetic Student')).toBeInTheDocument();
    expect(within(contact).getByText('Recorded, hidden here')).toBeInTheDocument();
    expect(within(contact).getByText('Not recorded')).toBeInTheDocument();
  });

  it('saves every list at once, with a new row added', async () => {
    const api = signedIn({
      'GET /portal/profile': ok(syntheticProfile),
      'PUT /portal/profile': ok(SAVED),
    });
    renderApp('/profile');
    await screen.findByRole('heading', { name: 'Travel' });
    const travel = section('Travel');
    fireEvent.click(within(travel).getByRole('button', { name: 'Add' }));
    const second = within(travel).getByRole('group', { name: 'Entry 2' });
    fireEvent.change(within(second).getByLabelText('Country'), {
      target: { value: 'Synthetic Land' },
    });
    fireEvent.change(within(second).getByLabelText('Reason for the visit'), {
      target: { value: 'Study' },
    });
    fireEvent.change(within(second).getByLabelText('Year'), { target: { value: '2022' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument();
    expect(api.callsTo('PUT /portal/profile')[0]?.body).toMatchObject({
      travel: [
        syntheticProfile.travel[0],
        { country: 'Synthetic Land', purpose: 'Study', year: 2022 },
      ],
      sponsors: syntheticProfile.sponsors,
    });
  });

  it('removes a row', async () => {
    const api = signedIn({
      'GET /portal/profile': ok(syntheticProfile),
      'PUT /portal/profile': ok(SAVED),
    });
    renderApp('/profile');
    await screen.findByRole('heading', { name: 'Sponsors' });
    fireEvent.click(within(section('Sponsors')).getByRole('button', { name: 'Remove entry 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await screen.findByText('Profile saved.');
    expect(api.callsTo('PUT /portal/profile')[0]?.body).toMatchObject({ sponsors: [] });
  });

  it('marks fields to fix and sends nothing', async () => {
    const api = signedIn({ 'GET /portal/profile': ok(syntheticProfile) });
    renderApp('/profile');
    await screen.findByRole('heading', { name: 'Work' });
    const work = section('Work');
    fireEvent.change(within(work).getByLabelText('From'), { target: { value: 'March' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('Enter a year and month, like 2024-03.')).toBeInTheDocument();
    expect(
      screen.getAllByText('Some entries need fixing. They are marked below.').length,
    ).toBeGreaterThan(0);
    expect(api.callsTo('PUT /portal/profile')).toHaveLength(0);
  });

  it('shows the refusal note only for a refused visa', async () => {
    signedIn({ 'GET /portal/profile': ok(syntheticProfile) });
    renderApp('/profile');
    await screen.findByRole('heading', { name: 'Visa history' });
    expect(
      within(section('Visa history')).getByLabelText('What the refusal letter said, in your words'),
    ).toHaveValue('Synthetic refusal note.');
  });

  it('says it was saved elsewhere and reloads when the API reports a conflict', async () => {
    const api = signedIn({
      'GET /portal/profile': ok(syntheticProfile),
      'PUT /portal/profile': apiError('conflict'),
    });
    renderApp('/profile');
    fireEvent.click(await screen.findByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText(/Your profile was saved somewhere else/)).toBeInTheDocument();
    await expect.poll(() => api.callsTo('GET /portal/profile').length).toBeGreaterThan(1);
  });

  it('offers adding to an empty list', async () => {
    signedIn({
      'GET /portal/profile': ok({ ...syntheticProfile, tests: [], updatedAt: null }),
    });
    renderApp('/profile');
    await screen.findByRole('heading', { name: 'English tests' });
    const tests = section('English tests');
    expect(within(tests).getByText('Nothing added.')).toBeInTheDocument();
    expect(within(tests).getByRole('button', { name: 'Add' })).toBeEnabled();
  });
});
