import { addDays, todayIso } from '@aos/ui';
import { chooseDatePreset, chooseOption, chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fill, NEVER, ownerSession, press, renderApp } from '@/test/render-app';
import { ORG_ID, plans } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };
const withPlans = { ...signedIn, 'GET /admin/plans': { body: plans } };

const heading = () => screen.findByRole('heading', { level: 1, name: 'New tenant' });

async function fillTheForm() {
  await heading();
  fill('Consultancy name', 'Synthetic Consultancy');
  await chooseOption(screen.getByLabelText('Plan'), /^Office/);
  await chooseDatePreset(screen.getByLabelText('Pilot ends on'), 'In 30 days');
  fill("Owner's name", 'Synthetic Owner');
  fill("Owner's email", 'owner@synthetic.invalid');
  fill('Reason', 'Signed pilot agreement');
}

describe('create tenant screen', () => {
  it('shows a skeleton while plans load', async () => {
    renderApp('/tenants/new', { ...signedIn, 'GET /admin/plans': NEVER });
    expect(await screen.findByLabelText('Loading plans')).toBeInTheDocument();
  });

  it('says plans are needed when there are none', async () => {
    renderApp('/tenants/new', { ...signedIn, 'GET /admin/plans': { body: { items: [] } } });
    expect(await screen.findByRole('heading', { name: 'No plans yet' })).toBeInTheDocument();
  });

  it('shows the error state when plans fail', async () => {
    renderApp('/tenants/new', { ...signedIn, 'GET /admin/plans': apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('offers only plans priced for the chosen billing rail', async () => {
    renderApp('/tenants/new', withPlans);
    await heading();
    const planNames = async () => {
      fireEvent.keyDown(screen.getByLabelText('Plan'), { key: 'Enter' });
      const listbox = await screen.findByRole('listbox');
      const names = within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent);
      fireEvent.keyDown(listbox, { key: 'Escape' });
      return names;
    };
    expect(await planNames()).toEqual([
      expect.stringMatching(/^Office/),
      expect.stringMatching(/^Growth/),
    ]);
    chooseSegment('Dodo Payments');
    expect(await planNames()).toEqual([expect.stringMatching(/^Office \(USD\)/)]);
  });

  it('requires a reason and the other fields before calling the API', async () => {
    const { changes } = renderApp('/tenants/new', withPlans);
    await heading();
    press('Create tenant');
    expect(await screen.findByText('Enter the consultancy name')).toBeInTheDocument();
    expect(screen.getByLabelText('Plan')).toHaveAccessibleDescription('Choose a plan');
    expect(screen.getByText(/Write why/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('shows a field problem the API reports', async () => {
    renderApp('/tenants/new', {
      ...withPlans,
      'POST /admin/tenants': apiError(400, 'invalid_input', {
        message: 'Check the highlighted fields',
        issues: [{ path: 'body.ownerEmail', message: 'This email already has an invite' }],
      }),
    });
    await fillTheForm();
    press('Create tenant');
    expect(await screen.findByText('This email already has an invite')).toBeInTheDocument();
  });

  it('creates the tenant and shows the owner invite once', async () => {
    const { changes } = renderApp('/tenants/new', {
      ...withPlans,
      'POST /admin/tenants': {
        body: {
          organisationId: ORG_ID,
          inviteUrl: 'http://localhost:8080/accept-invite#token=synthetic',
        },
      },
    });
    await fillTheForm();
    press('Create tenant');
    expect(
      await screen.findByRole('heading', { name: 'Synthetic Consultancy is set up' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('http://localhost:8080/accept-invite#token=synthetic'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the tenant' })).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({
      organisationName: 'Synthetic Consultancy',
      countryCode: 'NP',
      branchName: 'Main branch',
      billingRail: 'npr',
      planCode: 'np-office-monthly',
      status: 'pilot',
      pilotEndsOn: addDays(todayIso(), 30),
      ownerName: 'Synthetic Owner',
      ownerEmail: 'owner@synthetic.invalid',
      reason: 'Signed pilot agreement',
    });
  });
});
