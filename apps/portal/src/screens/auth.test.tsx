import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { rememberOrganisation, rememberedOrganisation } from '@/lib/sign-in-place';
import { apiError, fakeApi, ok, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  INVITE_TOKEN,
  meWithoutConsent,
  ORG_ID,
  syntheticHome,
  syntheticMe,
  syntheticNotice,
} from '@/test/synthetic/portal';

const INVITE_PATH = `/invite#token=${INVITE_TOKEN}`;
const CODE_SENT = { maskedEmail: 's•••@synthetic.invalid', expiresAt: '2026-12-08T10:10:00.000Z' };
const SIGNED_IN = { next: 'home' };

function enterCode(code: string) {
  fireEvent.change(screen.getByLabelText('Six-digit code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('invite', () => {
  it('takes the token out of the address before anything else', async () => {
    fakeApi({});
    const { router } = renderApp(INVITE_PATH);
    await screen.findByRole('heading', { name: 'Open your student portal' });
    expect(router.state.location.hash).toBe('');
    expect(router.state.location.href).not.toContain('synthetic-secret');
  });

  it('sends the code for the token and shows the masked email', async () => {
    const api = fakeApi({ 'POST /portal/auth/invite/start': ok(CODE_SENT) });
    renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    expect(await screen.findByText(/s•••@synthetic\.invalid/)).toBeInTheDocument();
    expect(api.callsTo('POST /portal/auth/invite/start')[0]?.body).toEqual({ token: INVITE_TOKEN });
  });

  it('signs in with the code and goes to consent when none stands', async () => {
    const api = fakeApi({
      'POST /portal/auth/invite/start': ok(CODE_SENT),
      'POST /portal/auth/invite/verify': ok(SIGNED_IN),
      'GET /portal/me': ok(meWithoutConsent),
      'GET /portal/consent/notice': ok(syntheticNotice),
    });
    const { router } = renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    await screen.findByLabelText('Six-digit code');
    enterCode('123 456');
    expect(await screen.findByRole('heading', { name: 'Your consent' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/consent');
    expect(api.callsTo('POST /portal/auth/invite/verify')[0]?.body).toEqual({
      token: INVITE_TOKEN,
      code: '123456',
    });
    expect(rememberedOrganisation()).toBe(ORG_ID);
  });

  it('goes home after the code when consent stands', async () => {
    fakeApi({
      'POST /portal/auth/invite/start': ok(CODE_SENT),
      'POST /portal/auth/invite/verify': ok(SIGNED_IN),
      'GET /portal/me': ok(syntheticMe),
      'GET /portal/home': ok(syntheticHome),
    });
    renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    await screen.findByLabelText('Six-digit code');
    enterCode('123456');
    expect(await screen.findByRole('heading', { name: 'Hello Synthetic' })).toBeInTheDocument();
  });

  it('holds back a code that is not six digits', async () => {
    const api = fakeApi({ 'POST /portal/auth/invite/start': ok(CODE_SENT) });
    renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    await screen.findByLabelText('Six-digit code');
    enterCode('123');
    expect(await screen.findByText('Enter the six digits from the email.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/auth/invite/verify')).toHaveLength(0);
  });

  it('says a wrong code is not right, without the server text', async () => {
    fakeApi({
      'POST /portal/auth/invite/start': ok(CODE_SENT),
      'POST /portal/auth/invite/verify': apiError('unauthenticated'),
    });
    renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    await screen.findByLabelText('Six-digit code');
    enterCode('000000');
    expect(await screen.findByText(/That code is not right or has expired/)).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('says plainly when codes cannot be sent yet', async () => {
    fakeApi({ 'POST /portal/auth/invite/start': apiError('unavailable') });
    renderApp(INVITE_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    expect(
      await screen.findByText('Sign-in codes cannot be sent yet. Ask your counsellor.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['with no token', '/invite', undefined],
    ['with a token the API does not know', INVITE_PATH, apiError('not_found')],
  ])('shows the broken-link state %s', async (_, path, answer) => {
    fakeApi(answer ? { 'POST /portal/auth/invite/start': answer } : {});
    renderApp(path);
    if (answer) fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    expect(
      await screen.findByRole('heading', { name: 'This invite link does not work' }),
    ).toBeInTheDocument();
  });
});

describe('sign-in link', () => {
  const SIGN_IN_PATH = `/sign-in/${ORG_ID}`;

  it('sends a code for the email, then signs in with it', async () => {
    const api = fakeApi({
      'POST /portal/auth/sign-in/start': ok({ next: 'enter_code' }),
      'POST /portal/auth/sign-in/verify': ok(SIGNED_IN),
      'GET /portal/me': ok(syntheticMe),
      'GET /portal/home': ok(syntheticHome),
    });
    renderApp(SIGN_IN_PATH);
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'student@synthetic.invalid' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send my code' }));
    expect(
      await screen.findByText(/If student@synthetic\.invalid has a portal account/),
    ).toBeInTheDocument();
    enterCode('654321');
    expect(await screen.findByRole('heading', { name: 'Hello Synthetic' })).toBeInTheDocument();
    expect(api.callsTo('POST /portal/auth/sign-in/verify')[0]?.body).toEqual({
      organisationId: ORG_ID,
      email: 'student@synthetic.invalid',
      code: '654321',
    });
  });

  it('asks for an email before sending anything', async () => {
    const api = fakeApi({});
    renderApp(SIGN_IN_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my code' }));
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('refuses a link whose organisation is not an ID', async () => {
    fakeApi({});
    renderApp('/sign-in/not-an-id');
    expect(
      await screen.findByRole('heading', { name: 'This sign-in link does not work' }),
    ).toBeInTheDocument();
  });

  it('goes back to the organisation this tab signed in to', async () => {
    fakeApi({});
    rememberOrganisation(ORG_ID);
    const { router } = renderApp('/sign-in?ended=true');
    expect(
      await screen.findByText('You were signed out. Sign in again to continue.'),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(SIGN_IN_PATH);
  });
});
