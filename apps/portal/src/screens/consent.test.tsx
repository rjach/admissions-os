import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import {
  meWithOldConsent,
  meWithoutConsent,
  NOTICE_VERSION,
  STUDENT_ID,
  syntheticHome,
  syntheticMe,
  syntheticNotice,
} from '@/test/synthetic/portal';

const CONSENT_SAVED = { studentId: STUDENT_ID, consentId: 'f0000000000000000000000b' };

function withoutConsent(routes: Parameters<typeof signedIn>[0] = {}) {
  return signedIn({
    'GET /portal/me': ok(meWithoutConsent),
    'GET /portal/consent/notice': ok(syntheticNotice),
    ...routes,
  });
}

function tick(name: RegExp) {
  fireEvent.click(screen.getByRole('checkbox', { name }));
}

/** Ticks both required boxes once the form has loaded. */
async function tickRequired() {
  await screen.findByRole('button', { name: 'Give consent' });
  tick(/my consultancy using my information/);
  tick(/sent and stored outside Nepal/);
}

describe('consent', () => {
  it('sends a student without consent here from any other page', async () => {
    withoutConsent();
    const { router } = renderApp('/documents');
    expect(await screen.findByRole('heading', { name: 'Your consent' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/consent');
  });

  it('shows the notice in its sections', async () => {
    withoutConsent();
    renderApp('/consent');
    expect(
      await screen.findByRole('heading', {
        name: 'How Synthetic Consultancy uses your information',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Synthetic heading two' })).toBeInTheDocument();
    expect(screen.getByText(`Notice version ${NOTICE_VERSION}`)).toBeInTheDocument();
  });

  it('asks for both required ticks and who gives consent before sending', async () => {
    const api = withoutConsent();
    renderApp('/consent');
    fireEvent.click(await screen.findByRole('button', { name: 'Give consent' }));
    expect(await screen.findAllByText('Tick this to continue.')).toHaveLength(2);
    expect(screen.getByText('Fill this in.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/consent')).toHaveLength(0);
  });

  it('clears each message as soon as its box is ticked, without pressing the button again', async () => {
    withoutConsent();
    renderApp('/consent');
    fireEvent.click(await screen.findByRole('button', { name: 'Give consent' }));
    expect(await screen.findAllByText('Tick this to continue.')).toHaveLength(2);
    tick(/my consultancy using my information/);
    expect(screen.getAllByText('Tick this to continue.')).toHaveLength(1);
    tick(/sent and stored outside Nepal/);
    expect(screen.queryByText('Tick this to continue.')).not.toBeInTheDocument();
    tick(/sent and stored outside Nepal/);
    expect(screen.getAllByText('Tick this to continue.')).toHaveLength(1);
  });

  it('records the service and abroad ticks separately, AI reading left off, then goes home', async () => {
    const api = withoutConsent({
      'POST /portal/consent': () => {
        // Once consent is recorded, the session check finds it.
        api.answer('GET /portal/me', ok(syntheticMe));
        return ok(CONSENT_SAVED);
      },
      'GET /portal/home': ok(syntheticHome),
    });
    renderApp('/consent');
    await tickRequired();
    await chooseOption(
      screen.getByLabelText('Who is giving consent'),
      'Me, the student (I am 18 or older)',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Give consent' }));
    expect(await screen.findByRole('heading', { name: 'Hello Synthetic' })).toBeInTheDocument();
    expect(api.callsTo('POST /portal/consent')[0]?.body).toEqual({
      noticeVersion: NOTICE_VERSION,
      servicePurposeAccepted: true,
      crossBorderAccepted: true,
      aiReadingAccepted: false,
      givenBy: 'student',
    });
  });

  it('needs the guardian’s name when a guardian gives consent', async () => {
    const api = withoutConsent({ 'POST /portal/consent': ok(CONSENT_SAVED) });
    renderApp('/consent');
    await tickRequired();
    tick(/AI reading/);
    await chooseOption(screen.getByLabelText('Who is giving consent'), 'My parent or guardian');
    fireEvent.click(screen.getByRole('button', { name: 'Give consent' }));
    expect(
      await screen.findByText('Enter the full name of the parent or guardian.'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Parent or guardian’s full name'), {
      target: { value: 'Synthetic Guardian' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Give consent' }));
    await screen.findByRole('button', { name: /Saving your consent|Give consent/ });
    await expect
      .poll(() => api.callsTo('POST /portal/consent')[0]?.body)
      .toMatchObject({
        aiReadingAccepted: true,
        givenBy: 'guardian',
        guardianName: 'Synthetic Guardian',
      });
  });

  it('says the notice changed when the API refuses an old version', async () => {
    withoutConsent({ 'POST /portal/consent': apiError('conflict') });
    renderApp('/consent');
    await tickRequired();
    await chooseOption(
      screen.getByLabelText('Who is giving consent'),
      'Me, the student (I am 18 or older)',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Give consent' }));
    expect(
      await screen.findByText(/The notice changed while you were reading/),
    ).toBeInTheDocument();
  });

  it('says a guardian must consent when the API finds the student under 18', async () => {
    withoutConsent({
      'POST /portal/consent': apiError('invalid_input', [
        { path: 'body.givenBy', message: 'Synthetic' },
      ]),
    });
    renderApp('/consent');
    await tickRequired();
    await chooseOption(
      screen.getByLabelText('Who is giving consent'),
      'Me, the student (I am 18 or older)',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Give consent' }));
    expect(
      await screen.findByText(/A parent or guardian must give this consent/),
    ).toBeInTheDocument();
  });

  it('asks again when the consent was given to an older notice', async () => {
    signedIn({
      'GET /portal/me': ok(meWithOldConsent),
      'GET /portal/consent/notice': ok(syntheticNotice),
    });
    renderApp('/consent');
    expect(
      await screen.findByRole('heading', { name: 'The notice has changed' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Give consent' })).toBeInTheDocument();
  });

  it('says consent is given, with the way to withdraw, when it is up to date', async () => {
    signedIn({ 'GET /portal/consent/notice': ok(syntheticNotice) });
    renderApp('/consent');
    expect(
      await screen.findByRole('heading', { name: 'You have given consent' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Privacy' })).toHaveAttribute('href', '/privacy');
  });
});
