import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fill, ownerSession, press, renderApp } from '@/test/render-app';
import { page } from '@/test/synthetic/fixtures';

const signedInApi = {
  'GET /admin/auth/session': { body: ownerSession },
  'GET /admin/tenants': { body: page([]) },
};

describe('sign-in screen', () => {
  it('asks for the missing email and password without calling the API', async () => {
    const { changes } = renderApp('/sign-in', {});
    await screen.findByRole('heading', { name: 'Sign in to the admin portal' });
    press('Continue');
    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('shows the refusal from the API', async () => {
    renderApp('/sign-in', {
      'POST /admin/auth/sign-in': apiError(401, 'unauthenticated', {
        message: 'The email or password is not right',
      }),
    });
    await screen.findByRole('heading', { name: 'Sign in to the admin portal' });
    fill('Email', 'owner@synthetic.invalid');
    fill('Password', 'synthetic-password');
    press('Continue');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email or password is not right',
    );
  });

  it('goes to the code step after the password', async () => {
    const { router, changes } = renderApp('/sign-in', {
      'POST /admin/auth/sign-in': { body: { next: 'two_factor' } },
    });
    await screen.findByRole('heading', { name: 'Sign in to the admin portal' });
    fill('Email', 'owner@synthetic.invalid');
    fill('Password', 'synthetic-password');
    press('Continue');
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/two-factor');
    expect(changes()[0]?.body).toEqual({
      email: 'owner@synthetic.invalid',
      password: 'synthetic-password',
    });
  });

  it('goes to enrolment when two-factor is not set up yet', async () => {
    renderApp('/sign-in', { 'POST /admin/auth/sign-in': { body: { next: 'enrol_two_factor' } } });
    await screen.findByRole('heading', { name: 'Sign in to the admin portal' });
    fill('Email', 'owner@synthetic.invalid');
    fill('Password', 'synthetic-password');
    press('Continue');
    expect(await screen.findByRole('heading', { name: 'Set up two-factor' })).toBeInTheDocument();
  });
});

describe('two-factor screen', () => {
  it('refuses a code that is not six digits', async () => {
    const { changes } = renderApp('/two-factor', {});
    await screen.findByRole('heading', { name: 'Enter your code' });
    fill('Code', '12ab');
    press('Sign in');
    expect(await screen.findByText('Enter the six digits')).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('opens the tenants list after a good code', async () => {
    const { router } = renderApp('/two-factor', {
      ...signedInApi,
      'POST /admin/auth/two-factor': { body: { next: 'app' } },
    });
    await screen.findByRole('heading', { name: 'Enter your code' });
    fill('Code', '123456');
    press('Sign in');
    expect(await screen.findByRole('heading', { name: 'Tenants' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/tenants');
  });
});

describe('enrol screen', () => {
  it('shows a QR code and the setup key, then turns two-factor on', async () => {
    const { changes } = renderApp('/enrol', {
      ...signedInApi,
      'POST /admin/auth/two-factor/enrol': {
        body: {
          secret: 'JBSWY3DPEHPK3PXP',
          otpauthUri: 'otpauth://totp/Synthetic?secret=JBSWY3DPEHPK3PXP',
        },
      },
      'POST /admin/auth/two-factor/enrol/confirm': { body: { next: 'app' } },
    });
    await screen.findByRole('heading', { name: 'Set up two-factor' });
    press('Show my setup key');
    expect(await screen.findByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'QR code that adds Admissions OS to your authenticator app',
      }),
    ).toBeInTheDocument();
    fill('Code from the app', '654321');
    press('Turn on two-factor');
    expect(await screen.findByRole('heading', { name: 'Tenants' })).toBeInTheDocument();
    expect(changes().map((request) => request.path)).toEqual([
      '/admin/auth/two-factor/enrol',
      '/admin/auth/two-factor/enrol/confirm',
    ]);
  });

  it('shows why the setup key could not be made', async () => {
    renderApp('/enrol', {
      'POST /admin/auth/two-factor/enrol': apiError(401, 'unauthenticated', {
        message: 'Sign in again to set up two-factor',
      }),
    });
    await screen.findByRole('heading', { name: 'Set up two-factor' });
    press('Show my setup key');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign in again to set up two-factor',
    );
  });
});

describe('accept-invite screen', () => {
  it('shows not found when the link has no token', async () => {
    renderApp('/accept-invite', {});
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('removes the token from the address before the person can see it', async () => {
    const { router } = renderApp('/accept-invite#token=synthetic.token', {});
    await screen.findByRole('heading', { name: 'Join the admin portal' });
    expect(router.state.location.hash).toBe('');
    expect(router.state.location.href).not.toContain('synthetic.token');
  });

  it('sets the name and password, then moves to two-factor setup', async () => {
    const { router, changes } = renderApp('/accept-invite#token=synthetic.token', {
      'POST /admin/auth/accept-invite': { body: { next: 'enrol_two_factor' } },
    });
    await screen.findByRole('heading', { name: 'Join the admin portal' });
    fill('Your name', 'Synthetic Support');
    fill('Password', 'a synthetic long password');
    press('Continue');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/enrol');
    });
    expect(changes()[0]?.body).toEqual({
      token: 'synthetic.token',
      name: 'Synthetic Support',
      password: 'a synthetic long password',
    });
  });

  it('asks for a longer password without calling the API', async () => {
    const { changes } = renderApp('/accept-invite#token=synthetic.token', {});
    await screen.findByRole('heading', { name: 'Join the admin portal' });
    fill('Your name', 'Synthetic Support');
    fill('Password', 'short');
    press('Continue');
    expect(await screen.findByText(/Use at least \d+ characters/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });
});
