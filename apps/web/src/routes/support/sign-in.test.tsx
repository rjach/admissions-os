import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  EMPTY_TODAY,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const START = 'POST /auth/support-session';
const SUPPORT = sessionAs({
  user: { id: 'support-user', name: 'Admissions OS support', email: '' },
  support: { accessEndsAt: '2026-12-10T12:00:00.000Z' },
});

async function typeCode(code: string) {
  fireEvent.change(await screen.findByLabelText('Support code', {}, FIRST_RENDER_WAIT), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Start the support session' }));
}

describe('support sign-in', () => {
  it('turns a code typed in lower case without hyphens into a session, then opens the app', async () => {
    const api = fakeApi({
      [START]: ok({ next: 'app', accessEndsAt: '2026-12-10T12:00:00.000Z' }),
      'GET /auth/session': ok(SUPPORT),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router } = renderApp('/support/sign-in');
    await typeCode(' abcdefghjkmn ');
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
    expect(api.callsTo(START)[0]?.body).toEqual({ code: 'ABCDEFGHJKMN' });
    expect(
      await screen.findByRole('region', { name: 'Support session' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('says how long a code works, from the lifetime the API uses', async () => {
    fakeApi({});
    renderApp('/support/sign-in');
    expect(
      await screen.findByText(/It works once, for 2 minutes\./, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it.each(['ABCD-EFGH', 'ABCD-EFGH-JKM0', 'not a code'])(
    'refuses %s without asking the API',
    async (code) => {
      const api = fakeApi({});
      renderApp('/support/sign-in');
      await typeCode(code);
      expect(await screen.findByText(/Enter the 12-letter code as shown/)).toBeInTheDocument();
      expect(api.callsTo(START)).toHaveLength(0);
    },
  );

  it.each([
    ['unauthenticated', /wrong, already used or expired/],
    ['conflict', /not approved any more, or has ended/],
    ['rate_limited', /Too many attempts/],
    ['member_session_active', /Sign out of your own account first/],
    ['internal', /Check your connection/],
  ] as const)('says what to do when the code is refused with %s', async (code, sentence) => {
    fakeApi({ [START]: apiError(code) });
    renderApp('/support/sign-in');
    await typeCode('ABCD-EFGH-JKMN');
    expect(await screen.findByRole('alert')).toHaveTextContent(sentence);
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('asks a member signed in in this browser to sign out first, then offers the code', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'POST /auth/sign-out': ok({ next: 'sign_in' }),
    });
    renderApp('/support/sign-in');
    expect(
      await screen.findByText(/Sign out of your own account first/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Support code')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out of your account' }));
    expect(await screen.findByLabelText('Support code')).toBeInTheDocument();
    expect(api.callsTo('POST /auth/sign-out')).toHaveLength(1);
  });

  it('says the support session ended when the app brought the person back', async () => {
    fakeApi({ 'GET /auth/session': apiError('unauthenticated') });
    renderApp('/support/sign-in?ended=true');
    expect(await screen.findByRole('status', {}, FIRST_RENDER_WAIT)).toHaveTextContent(
      'Your support session has ended.',
    );
  });

  it('says nothing about an ended session on an ordinary visit', async () => {
    fakeApi({ 'GET /auth/session': apiError('unauthenticated') });
    renderApp('/support/sign-in');
    await screen.findByLabelText('Support code', {}, FIRST_RENDER_WAIT);
    expect(screen.queryByText(/has ended/)).not.toBeInTheDocument();
  });

  it('is not linked from the ordinary sign-in screen', async () => {
    fakeApi({ 'GET /auth/session': apiError('unauthenticated') });
    renderApp('/sign-in');
    await screen.findByRole('heading', { name: 'Sign in' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('link', { name: /support/i })).not.toBeInTheDocument();
  });
});
