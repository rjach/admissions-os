import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

const EMPTY_TEAM = { items: [], nextCursor: null };

describe('the sign-in gate', () => {
  it('sends a person who is not signed in to the sign-in screen', async () => {
    fakeApi({ 'GET /auth/session': apiError('unauthenticated') });
    const { router } = renderApp('/team');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('shows the home screen with the organisation name to a signed-in person', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION) });
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Synthetic Consultancy' }),
    ).toBeInTheDocument();
    expect(screen.getByText('You are signed in as Synthetic Owner.')).toBeInTheDocument();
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
});

describe('the signed-in frame', () => {
  it('shows the team link to an owner', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION) });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Team' })).toBeInTheDocument();
  });

  it('hides the team link from a counsellor', async () => {
    fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) });
    renderApp('/');
    await screen.findByRole('heading', { name: 'Synthetic Consultancy' });
    expect(screen.queryByRole('link', { name: 'Team' })).not.toBeInTheDocument();
  });

  it('signs out with an empty JSON object, clears the cache and goes to sign-in', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'POST /auth/sign-out': ok({ next: 'sign_in' }),
    });
    const { router, queryClient } = renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(api.callsTo('POST /auth/sign-out')[0]?.body).toEqual({});
    await waitFor(() => expect(queryClient.getQueryCache().getAll()).toHaveLength(0));
  });

  it('stays and says so when signing out fails', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'POST /auth/sign-out': apiError('internal'),
    });
    const { router } = renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out');
    expect(router.state.location.pathname).toBe('/');
  });

  it('offers no organisation switch to a person in one organisation', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION) });
    renderApp('/');
    await screen.findByRole('heading', { name: 'Synthetic Consultancy' });
    expect(screen.queryByLabelText('Organisation')).not.toBeInTheDocument();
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
    });
    const { queryClient } = renderApp('/');
    const switcher = await screen.findByLabelText('Organisation');
    queryClient.setQueryData(['members', 'list'], 'data of the first organisation');

    api.answer(
      'GET /auth/session',
      ok(sessionAs({ organisation: twoOrganisations[1], organisations: twoOrganisations })),
    );
    fireEvent.change(switcher, { target: { value: 'org-b' } });

    expect(
      await screen.findByRole('heading', { name: 'Second Synthetic Consultancy' }),
    ).toBeInTheDocument();
    expect(api.callsTo('POST /auth/switch-organisation')[0]?.body).toEqual({
      organisationId: 'org-b',
    });
    expect(queryClient.getQueryData(['members', 'list'])).toBeUndefined();
  });
});
