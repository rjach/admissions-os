import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { holdInviteToken } from '@/lib/held-invite';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  EMPTY_TODAY,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

async function enterCode(code: string) {
  const field = await screen.findByLabelText('Six-digit code');
  fireEvent.change(field, { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

describe('two-factor screen', () => {
  it('offers the number pad and code autofill, and has the focus', async () => {
    fakeApi({});
    renderApp('/two-factor');
    const field = await screen.findByLabelText('Six-digit code');
    expect(field).toHaveAttribute('inputmode', 'numeric');
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    expect(field).toHaveFocus();
  });

  it('keeps only digits from what is typed or pasted', async () => {
    fakeApi({});
    renderApp('/two-factor');
    const field = await screen.findByLabelText('Six-digit code');
    fireEvent.change(field, { target: { value: '12a 34-56789' } });
    expect(field).toHaveValue('123456');
  });

  it('refuses a short code without calling the API', async () => {
    const api = fakeApi({});
    renderApp('/two-factor');
    await enterCode('123');
    expect(screen.getByLabelText('Six-digit code')).toHaveAccessibleDescription(
      'Enter the six digits shown in your authenticator app.',
    );
    expect(api.callsTo('POST /auth/two-factor')).toHaveLength(0);
  });

  it('signs in and opens the home screen with a fresh cache', async () => {
    const api = fakeApi({
      'POST /auth/two-factor': ok({ next: 'app' }),
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router, queryClient } = renderApp('/two-factor');
    queryClient.setQueryData(['session'], null);
    await enterCode('123456');

    // The home address opens the person's day.
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/today');
    expect(api.callsTo('POST /auth/two-factor')[0]?.body).toEqual({ code: '123456' });
  });

  it('returns to a waiting invite instead of home', async () => {
    fakeApi({ 'POST /auth/two-factor': ok({ next: 'app' }) });
    holdInviteToken('synthetic-invite-token');
    const { router } = renderApp('/two-factor');
    await enterCode('123456');
    expect(await screen.findByRole('button', { name: 'Accept invite' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accept-invite');
  });

  it('explains a wrong code and offers to sign in again', async () => {
    fakeApi({ 'POST /auth/two-factor': apiError('unauthenticated') });
    renderApp('/two-factor');
    await enterCode('000000');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The code is wrong or has expired.');
    expect(screen.getByRole('link', { name: 'sign in again' })).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Six-digit code')).toHaveValue('');
  });

  it('points to setup when two-factor is not set up', async () => {
    fakeApi({ 'POST /auth/two-factor': apiError('conflict') });
    renderApp('/two-factor');
    await enterCode('123456');
    expect(await screen.findByRole('link', { name: 'Set it up now' })).toBeInTheDocument();
  });
});
