import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { COMPLIANCE_LOOKUPS, officeOf } from '@/test/synthetic-compliance';
import { illustrationIn, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}): Routes {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...COMPLIANCE_LOOKUPS,
    'GET /compliance/branches': page([officeOf()]),
    ...overrides,
  };
}

describe('/tools/renewals', () => {
  it('shows a skeleton in the shape of the offices while they load', async () => {
    fakeApi(routes({ 'GET /compliance/branches': 'never' }));
    renderApp('/tools/renewals');
    expect(
      await screen.findByRole('status', { name: 'Loading licence renewals' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('counts the days to each recorded expiry', async () => {
    fakeApi(routes());
    renderApp('/tools/renewals');
    const office = await screen.findByRole(
      'region',
      { name: 'Synthetic Town Office' },
      FIRST_RENDER_WAIT,
    );
    expect(within(office).getByText(/^Licence: 2027-01-31/)).toBeInTheDocument();
    expect(
      within(office).getByText('Deposit or guarantee: no expiry date recorded.'),
    ).toBeInTheDocument();
  });

  it('says where offices come from, with an illustration, when there are none', async () => {
    fakeApi(routes({ 'GET /compliance/branches': page([]) }));
    renderApp('/tools/renewals');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No open offices' },
      FIRST_RENDER_WAIT,
    );
    const state = heading.closest('[role="status"]');
    expect(illustrationIn(state)).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Open branches' })).toBeInTheDocument();
  });

  it('shows the error state with a retry when the offices fail to load', async () => {
    fakeApi(routes({ 'GET /compliance/branches': apiError('internal') }));
    renderApp('/tools/renewals');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
