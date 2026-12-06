import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hasHeldInviteToken, holdInviteToken } from '@/lib/held-invite';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  EMPTY_TODAY,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

const TOKEN = 'synthetic-invite-token';
const INVITE_PATH = `/accept-invite#token=${TOKEN}`;
const PASSWORD = 'a synthetic pass phrase';

async function fillNewAccount(password = PASSWORD, confirmation = password) {
  fireEvent.change(await screen.findByLabelText('Full name'), {
    target: { value: 'Synthetic Counsellor' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm password'), {
    target: { value: confirmation },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create account and join' }));
}

describe('accept invite screen, from the link', () => {
  it('removes the token from the address before the person can see it', async () => {
    fakeApi({});
    const { router } = renderApp(INVITE_PATH);
    await screen.findByLabelText('Full name');
    expect(router.state.location.hash).toBe('');
    expect(router.state.location.href).not.toContain(TOKEN);
  });

  it('sends the token in the request body with the new account', async () => {
    const api = fakeApi({ 'POST /auth/accept-invite': ok({ next: 'enrol_two_factor' }) });
    renderApp(INVITE_PATH);
    await fillNewAccount();

    await screen.findByRole('heading', { name: 'Set up two-factor' });
    expect(api.callsTo('POST /auth/accept-invite')[0]?.body).toEqual({
      token: TOKEN,
      name: 'Synthetic Counsellor',
      password: PASSWORD,
    });
  });

  it('goes straight to two-factor setup when the API starts a session', async () => {
    fakeApi({ 'POST /auth/accept-invite': ok({ next: 'enrol_two_factor' }) });
    const { router } = renderApp(INVITE_PATH);
    await fillNewAccount();
    expect(await screen.findByRole('heading', { name: 'Set up two-factor' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/enrol-two-factor');
  });

  it('asks a person who already has an account to sign in, and keeps the invite for after', async () => {
    fakeApi({ 'POST /auth/accept-invite': ok({ next: 'sign_in_to_accept' }) });
    const { router } = renderApp(INVITE_PATH);
    await fillNewAccount();

    expect(
      await screen.findByRole('heading', { name: 'You already have an account' }),
    ).toBeInTheDocument();
    expect(hasHeldInviteToken()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to accept this invite' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(hasHeldInviteToken()).toBe(true);
  });

  it('shows the 12-character rule and holds back a short password', async () => {
    const api = fakeApi({});
    renderApp(INVITE_PATH);
    const password = await screen.findByLabelText('Password');
    expect(password).toHaveAccessibleDescription(/At least 12 characters/);
    await fillNewAccount('too short');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
      /Use at least 12 characters\./,
    );
    expect(api.callsTo('POST /auth/accept-invite')).toHaveLength(0);
  });

  it('holds back passwords that do not match', async () => {
    fakeApi({});
    renderApp(INVITE_PATH);
    await fillNewAccount(PASSWORD, 'a different pass phrase');
    expect(screen.getByLabelText('Confirm password')).toHaveAccessibleDescription(
      'The two passwords do not match.',
    );
  });

  it('ties a breached password answer to the password field', async () => {
    fakeApi({
      'POST /auth/accept-invite': apiError('invalid_input', [
        { path: 'body.password', message: RAW_SERVER_MESSAGE },
      ]),
    });
    renderApp(INVITE_PATH);
    await fillNewAccount();
    expect(
      await screen.findByText(
        'This password appears in a known data breach. Choose a different password.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the not-found state with its picture for an invalid or expired invite', async () => {
    fakeApi({ 'POST /auth/accept-invite': apiError('not_found') });
    renderApp(INVITE_PATH);
    await fillNewAccount();
    expect(
      await screen.findByRole('heading', { name: 'This invite link does not work' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status').querySelector('svg')).not.toBeNull();
  });

  it('shows the not-found state when the link has no token', async () => {
    fakeApi({});
    renderApp('/accept-invite');
    expect(
      await screen.findByRole('heading', { name: 'This invite link does not work' }),
    ).toBeInTheDocument();
  });

  it('keeps the token in memory, not the address, while an existing user signs in', async () => {
    fakeApi({});
    const { router } = renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in to accept this invite' }));

    expect(await screen.findByText(/Sign in to accept your invite/)).toBeInTheDocument();
    expect(router.state.location.href).toBe('/sign-in');
    expect(hasHeldInviteToken()).toBe(true);
  });
});

describe('accept invite screen, signed in with a waiting invite', () => {
  it('accepts as the current user and opens the home screen', async () => {
    holdInviteToken(TOKEN);
    const api = fakeApi({
      'POST /auth/accept-invite/current-user': ok({
        organisation: { id: 'org-b', name: 'Synthetic Partner Consultancy' },
      }),
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router } = renderApp('/accept-invite');
    fireEvent.click(await screen.findByRole('button', { name: 'Accept invite' }));

    // The home address opens the person's day.
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/today');
    expect(api.callsTo('POST /auth/accept-invite/current-user')[0]?.body).toEqual({
      token: TOKEN,
    });
    expect(hasHeldInviteToken()).toBe(false);
  });

  it('forgets the token and shows the not-found state when the invite is refused', async () => {
    holdInviteToken(TOKEN);
    fakeApi({ 'POST /auth/accept-invite/current-user': apiError('not_found') });
    renderApp('/accept-invite');
    fireEvent.click(await screen.findByRole('button', { name: 'Accept invite' }));
    expect(
      await screen.findByRole('heading', { name: 'This invite link does not work' }),
    ).toBeInTheDocument();
    expect(hasHeldInviteToken()).toBe(false);
  });

  it('asks the person to sign in again when their session has ended', async () => {
    holdInviteToken(TOKEN);
    fakeApi({ 'POST /auth/accept-invite/current-user': apiError('unauthenticated') });
    renderApp('/accept-invite');
    fireEvent.click(await screen.findByRole('button', { name: 'Accept invite' }));
    expect(
      await screen.findByRole('button', { name: 'Sign in to accept this invite' }),
    ).toBeInTheDocument();
    expect(hasHeldInviteToken()).toBe(true);
  });
});
