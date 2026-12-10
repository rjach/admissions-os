import { openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, EMPTY_TODAY, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { sessionKeys } from '@/lib/session';
import { renderApp } from '@/test/render-app';

const EMPTY_TEAM = { items: [], nextCursor: null };
const SUPPORT_SESSION = sessionAs({
  user: { id: 'support-user', name: 'Admissions OS support', email: '' },
  support: { accessEndsAt: '2026-12-10T12:00:00.000Z' },
});

/** Opens the account menu, chooses Sign out, and returns the confirmation it asks for. */
async function chooseSignOut() {
  openMenu(await screen.findByRole('button', { name: 'Account menu for Synthetic Owner' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
  return within(await screen.findByRole('alertdialog', { name: 'Sign out?' }));
}

describe('the sign-in gate', () => {
  it('sends a person who is not signed in to the sign-in screen', async () => {
    fakeApi({ 'GET /auth/session': apiError('unauthenticated') });
    const { router } = renderApp('/team');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('opens the person’s day at the home address, in their organisation', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': ok(EMPTY_TODAY) });
    const { router } = renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/today');
    // With one organisation the sidebar names it without offering a switch.
    expect(screen.getAllByText('Synthetic Consultancy').length).toBeGreaterThan(0);
  });

  it('shows the error state with a retry when the session cannot be checked', async () => {
    fakeApi({ 'GET /auth/session': apiError('internal') });
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('returns to sign-in when the session ends while a screen is open', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': apiError('unauthenticated'),
    });
    const { router } = renderApp('/team');
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
  });

  it('returns support staff to the support sign-in, saying their session ended', async () => {
    fakeApi({
      'GET /auth/session': ok(SUPPORT_SESSION),
      'GET /members': apiError('unauthenticated'),
    });
    const { router } = renderApp('/team');
    expect(await screen.findByRole('status')).toHaveTextContent('Your support session has ended.');
    expect(router.state.location.pathname).toBe('/support/sign-in');
  });

  it('returns support staff to the support sign-in on a fresh load after their session ended', async () => {
    const api = fakeApi({ 'GET /auth/session': apiError('support_session_ended') });
    const { router } = renderApp('/today');
    expect(await screen.findByRole('status')).toHaveTextContent('Your support session has ended.');
    expect(router.state.location.pathname).toBe('/support/sign-in');
    expect(screen.getByLabelText('Support code')).toBeInTheDocument();
    // The sign-in page reads the session too; that read must not start another round.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(api.callsTo('GET /auth/session').length).toBeLessThanOrEqual(2);
    expect(router.state.location.pathname).toBe('/support/sign-in');
  });

  it('returns support staff to the support sign-in when a read says the session ended', async () => {
    fakeApi({
      'GET /auth/session': ok(SUPPORT_SESSION),
      'GET /members': apiError('support_session_ended'),
    });
    const { router } = renderApp('/team');
    await waitFor(() => expect(router.state.location.pathname).toBe('/support/sign-in'));
  });

  it('returns support staff to the support sign-in when the session is read again and gone', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(SUPPORT_SESSION),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router, queryClient } = renderApp('/today');
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    api.answer('GET /auth/session', apiError('unauthenticated'));
    await queryClient.invalidateQueries({ queryKey: sessionKeys.current() });
    await waitFor(() => expect(router.state.location.pathname).toBe('/support/sign-in'));
    expect(await screen.findByRole('status')).toHaveTextContent('Your support session has ended.');
  });
});

describe('the signed-in frame', () => {
  it('shows the team link to an owner', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': ok(EMPTY_TODAY) });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Team' })).toBeInTheDocument();
  });

  it('shows the owner how many support requests wait, on the Security link', async () => {
    fakeApi({
      'GET /auth/session': ok({ ...OWNER_SESSION, waitingSupportRequests: 2 }),
      'GET /today': ok(EMPTY_TODAY),
    });
    renderApp('/');
    const link = await screen.findByRole('link', { name: 'Security, 2 support requests waiting' });
    expect(within(link).getByText('2')).toBeInTheDocument();
  });

  it('says one support request waits in the singular', async () => {
    fakeApi({
      'GET /auth/session': ok({ ...OWNER_SESSION, waitingSupportRequests: 1 }),
      'GET /today': ok(EMPTY_TODAY),
    });
    renderApp('/');
    expect(
      await screen.findByRole('link', { name: 'Security, 1 support request waiting' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['none wait', 0],
    ['the session has no count', undefined],
  ])('shows the plain Security link when %s', async (_case, waiting) => {
    fakeApi({
      'GET /auth/session': ok({ ...OWNER_SESSION, waitingSupportRequests: waiting }),
      'GET /today': ok(EMPTY_TODAY),
    });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Security' })).toBeInTheDocument();
  });

  it('hides the team link from a counsellor', async () => {
    fakeApi({
      'GET /auth/session': ok(sessionAs({ role: 'counsellor' })),
      'GET /today': ok(EMPTY_TODAY),
    });
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    expect(screen.queryByRole('link', { name: 'Team' })).not.toBeInTheDocument();
  });

  it('asks before signing out, and stays when the person cancels', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': ok(EMPTY_TODAY) });
    const { router } = renderApp('/today');
    const confirmation = await chooseSignOut();
    expect(api.callsTo('POST /auth/sign-out')).toHaveLength(0);
    fireEvent.click(confirmation.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(api.callsTo('POST /auth/sign-out')).toHaveLength(0);
    expect(router.state.location.pathname).toBe('/today');
  });

  it('signs out with an empty JSON object, clears the cache and goes to sign-in', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'POST /auth/sign-out': ok({ next: 'sign_in' }),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router, queryClient } = renderApp('/');
    const confirmation = await chooseSignOut();
    fireEvent.click(confirmation.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(api.callsTo('POST /auth/sign-out')[0]?.body).toEqual({});
    await waitFor(() => expect(queryClient.getQueryCache().getAll()).toHaveLength(0));
  });

  it('stays and says so when signing out fails', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'POST /auth/sign-out': apiError('internal'),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router } = renderApp('/');
    const confirmation = await chooseSignOut();
    fireEvent.click(confirmation.getByRole('button', { name: 'Sign out' }));
    expect(await confirmation.findByRole('alert')).toHaveTextContent('Could not sign out');
    expect(router.state.location.pathname).toBe('/today');
  });

  it('offers no organisation switch to a person in one organisation', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': ok(EMPTY_TODAY) });
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    expect(screen.queryByRole('button', { name: /Switch organisation/ })).not.toBeInTheDocument();
  });

  it('switches organisation, clears the cache and loads the new session', async () => {
    const twoOrganisations = [
      { id: 'org-a', name: 'Synthetic Consultancy' },
      { id: 'org-b', name: 'Second Synthetic Consultancy' },
    ];
    const api = fakeApi({
      'GET /auth/session': ok(sessionAs({ organisations: twoOrganisations })),
      'GET /members': ok(EMPTY_TEAM),
      'POST /auth/switch-organisation': ok({ organisation: twoOrganisations[1] }),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { queryClient } = renderApp('/');
    const switcher = await screen.findByRole('button', { name: /Switch organisation/ });
    queryClient.setQueryData(['members', 'list'], 'data of the first organisation');

    api.answer(
      'GET /auth/session',
      ok(sessionAs({ organisation: twoOrganisations[1], organisations: twoOrganisations })),
    );
    openMenu(switcher);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Second Synthetic Consultancy' }));

    expect(
      await screen.findByRole('button', {
        name: 'Organisation: Second Synthetic Consultancy. Switch organisation',
      }),
    ).toBeInTheDocument();
    expect(api.callsTo('POST /auth/switch-organisation')[0]?.body).toEqual({
      organisationId: 'org-b',
    });
    expect(queryClient.getQueryData(['members', 'list'])).toBeUndefined();
  });
});

describe('the area 11 settings links', () => {
  it.each([
    ['owner', 'Security', true],
    ['finance', 'Security', false],
    ['owner', 'Billing', true],
    ['finance', 'Billing', true],
    ['counsellor', 'Billing', false],
    ['owner', 'Data', true],
    ['branch_manager', 'Data', true],
    ['counsellor', 'Data', false],
  ] as const)('for the %s, the %s link is shown: %s', async (role, label, shown) => {
    fakeApi({ 'GET /auth/session': ok(sessionAs({ role })), 'GET /today': ok(EMPTY_TODAY) });
    renderApp('/today');
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    expect(Boolean(screen.queryByRole('link', { name: label }))).toBe(shown);
  });
});
