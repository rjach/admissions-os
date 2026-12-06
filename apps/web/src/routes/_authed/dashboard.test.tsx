import { chooseOption } from '@aos/ui/test';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { BRANCH_ID, illustrationIn, OTHER_BRANCH_ID } from '@/test/synthetic-records';

const DASHBOARD = {
  branches: [
    { id: BRANCH_ID, name: 'Synthetic Town Office' },
    { id: OTHER_BRANCH_ID, name: 'Synthetic Valley Office' },
  ],
  students: [
    { branchId: BRANCH_ID, stage: 'documents', count: 3 },
    { branchId: OTHER_BRANCH_ID, stage: 'documents', count: 2 },
  ],
  leads: [{ branchId: BRANCH_ID, stage: 'new', count: 4 }],
};

function countIn(section: string, stage: string): string | null | undefined {
  const region = screen.getByRole('region', { name: section });
  return within(region).getByText(stage).nextElementSibling?.textContent;
}

describe('dashboard screen', () => {
  it('shows counts by stage across all branches, then for one branch', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /dashboard': ok(DASHBOARD) });
    renderApp('/dashboard');
    await screen.findByRole('region', { name: 'Students' });
    expect(countIn('Students', 'Documents')).toBe('5');
    expect(countIn('Enquiries', 'New')).toBe('4');

    await chooseOption(screen.getByRole('combobox', { name: 'Branch' }), 'Synthetic Valley Office');
    expect(countIn('Students', 'Documents')).toBe('2');
    expect(countIn('Enquiries', 'New')).toBe('0');
  });

  it('shows the empty state with its picture before the first enquiry', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /dashboard': ok({ branches: [], students: [], leads: [] }),
    });
    renderApp('/dashboard');
    const heading = await screen.findByRole('heading', { name: 'No students or enquiries yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Record an enquiry' })).toBeInTheDocument();
  });

  it('shows the no-access state to a counsellor without asking the API', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) });
    renderApp('/dashboard');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /dashboard')).toHaveLength(0);
  });

  it('shows the error state when the counts fail', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /dashboard': apiError('internal') });
    renderApp('/dashboard');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
  });
});
