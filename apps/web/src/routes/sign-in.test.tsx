import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

function fillAndSubmit(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('sign-in screen', () => {
  it('puts the cursor in the email field', async () => {
    fakeApi({});
    renderApp('/sign-in');
    expect(await screen.findByLabelText('Email')).toHaveFocus();
  });

  it('ties a missing field error to its field and sends nothing', async () => {
    const api = fakeApi({});
    renderApp('/sign-in');
    await screen.findByLabelText('Email');
    fillAndSubmit('', '');

    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Enter your email address.');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password.');
    expect(api.callsTo('POST /auth/sign-in')).toHaveLength(0);
  });

  it.each([
    ['two_factor', '/two-factor', 'Enter your code'],
    ['enrol_two_factor', '/enrol-two-factor', 'Set up two-factor'],
  ])('goes to the next step the API names (%s)', async (next, path, heading) => {
    const api = fakeApi({ 'POST /auth/sign-in': ok({ next }) });
    const { router } = renderApp('/sign-in');
    await screen.findByLabelText('Email');
    fillAndSubmit('owner@synthetic.invalid', 'synthetic password');

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
    expect(api.callsTo('POST /auth/sign-in')[0]?.body).toEqual({
      email: 'owner@synthetic.invalid',
      password: 'synthetic password',
    });
  });

  it('gives one message for a wrong email, a wrong password and a locked account', async () => {
    fakeApi({ 'POST /auth/sign-in': apiError('unauthenticated') });
    renderApp('/sign-in');
    await screen.findByLabelText('Email');
    fillAndSubmit('owner@synthetic.invalid', 'wrong password');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email or password is wrong. After several wrong attempts the account is locked for a while',
    );
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('asks the person to wait when the device is rate limited', async () => {
    fakeApi({ 'POST /auth/sign-in': apiError('rate_limited') });
    renderApp('/sign-in');
    await screen.findByLabelText('Email');
    fillAndSubmit('owner@synthetic.invalid', 'synthetic password');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts from this device. Wait a minute, then try again.',
    );
  });

  it('says the connection failed when the API cannot be reached', async () => {
    fakeApi({ 'POST /auth/sign-in': apiError('internal') });
    renderApp('/sign-in');
    await screen.findByLabelText('Email');
    fillAndSubmit('owner@synthetic.invalid', 'synthetic password');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not sign in.'));
  });
});
