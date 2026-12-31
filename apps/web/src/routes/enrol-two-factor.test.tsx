import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, EMPTY_TODAY } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

const ENROLMENT = {
  secret: 'SYNTHETICSECRETKEY23',
  otpauthUri: 'otpauth://totp/Admissions%20OS:synthetic?secret=SYNTHETICSECRETKEY23',
};

async function showKey() {
  fireEvent.click(await screen.findByRole('button', { name: 'Show my setup key' }));
}

describe('enrol two-factor screen', () => {
  it('creates the key only when asked, sending an empty JSON object', async () => {
    const api = fakeApi({ 'POST /auth/two-factor/enrol': ok(ENROLMENT) });
    renderApp('/enrol-two-factor');
    await screen.findByRole('button', { name: 'Show my setup key' });
    expect(api.callsTo('POST /auth/two-factor/enrol')).toHaveLength(0);

    await showKey();
    expect(await screen.findByLabelText('Setup key')).toHaveTextContent('SYNT HETI CSEC RETK EY23');
    expect(api.callsTo('POST /auth/two-factor/enrol')[0]?.body).toEqual({});
  });

  it('shows a QR code to scan and a link for an app on the same device', async () => {
    fakeApi({ 'POST /auth/two-factor/enrol': ok(ENROLMENT) });
    renderApp('/enrol-two-factor');
    await showKey();
    expect(await screen.findByRole('link', { name: 'Open in authenticator app' })).toHaveAttribute(
      'href',
      ENROLMENT.otpauthUri,
    );
    expect(
      screen.getByRole('img', {
        name: 'QR code that adds Admissions OS to your authenticator app',
      }),
    ).toBeInTheDocument();
  });

  it('copies the key without spaces', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    // jsdom has no clipboard.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fakeApi({ 'POST /auth/two-factor/enrol': ok(ENROLMENT) });
    renderApp('/enrol-two-factor');
    await showKey();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy setup key' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('SYNTHETICSECRETKEY23');
  });

  it('finishes setup with a code and opens the home screen', async () => {
    const api = fakeApi({
      'POST /auth/two-factor/enrol': ok(ENROLMENT),
      'POST /auth/two-factor/enrol/confirm': ok({ next: 'app' }),
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /today': ok(EMPTY_TODAY),
    });
    const { router } = renderApp('/enrol-two-factor');
    await showKey();
    fireEvent.change(await screen.findByLabelText('Six-digit code'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

    // The home address opens the person's day.
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/today');
    expect(api.callsTo('POST /auth/two-factor/enrol/confirm')[0]?.body).toEqual({
      code: '654321',
    });
  });

  it('keeps the key on screen after a wrong code', async () => {
    fakeApi({
      'POST /auth/two-factor/enrol': ok(ENROLMENT),
      'POST /auth/two-factor/enrol/confirm': apiError('unauthenticated'),
    });
    renderApp('/enrol-two-factor');
    await showKey();
    fireEvent.change(await screen.findByLabelText('Six-digit code'), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The code is wrong or has expired.');
    expect(screen.getByLabelText('Setup key')).toHaveTextContent('SYNT HETI CSEC RETK EY23');
  });

  it('points to the code screen when two-factor is already set up', async () => {
    fakeApi({ 'POST /auth/two-factor/enrol': apiError('conflict') });
    renderApp('/enrol-two-factor');
    await showKey();
    expect(await screen.findByRole('link', { name: 'Enter your code' })).toBeInTheDocument();
  });

  it('asks the person to sign in again when the password step has expired', async () => {
    fakeApi({ 'POST /auth/two-factor/enrol': apiError('unauthenticated') });
    renderApp('/enrol-two-factor');
    await showKey();
    expect(await screen.findByRole('link', { name: 'Sign in again' })).toBeInTheDocument();
  });
});
