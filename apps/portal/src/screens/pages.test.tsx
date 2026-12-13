import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, ok, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import {
  emptyHome,
  ORG_ID,
  syntheticApplications,
  syntheticHome,
  syntheticMe,
} from '@/test/synthetic/portal';

/** Each page and the request it loads with. */
const PAGES = [
  ['/home', 'GET /portal/home'],
  ['/profile', 'GET /portal/profile'],
  ['/documents', 'GET /portal/documents'],
  ['/sponsor-list', 'GET /portal/sponsor-list'],
  ['/agreement', 'GET /portal/agreement'],
  ['/payments', 'GET /portal/payments'],
  ['/applications', 'GET /portal/applications'],
  ['/help', 'GET /portal/messages'],
  ['/privacy', 'GET /portal/privacy'],
] as const;

describe('every signed-in page', () => {
  it.each(PAGES)('%s shows the loading state while it loads', async (path, request) => {
    signedIn({ [request]: 'never' });
    renderApp(path);
    expect(await screen.findByRole('status', { name: 'Loading the page' })).toBeInTheDocument();
  });

  it.each(PAGES)(
    '%s shows the error state with a reference, never the server text',
    async (path, request) => {
      signedIn({ [request]: apiError('internal') });
      renderApp(path);
      expect(
        await screen.findByRole('heading', { name: 'Something went wrong' }),
      ).toBeInTheDocument();
      expect(screen.getByText(/req-test/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    },
  );

  it.each(PAGES)('%s sends a student without a session to sign in', async (path) => {
    signedIn({ 'GET /portal/me': apiError('unauthenticated') });
    const { router } = renderApp(path);
    expect(
      await screen.findByRole('heading', { name: 'Open your sign-in link' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
  });
});

describe('the frame', () => {
  it('names the organisation and offers the phone tab bar', async () => {
    signedIn({ 'GET /portal/home': ok(syntheticHome) });
    renderApp('/home');
    await screen.findByRole('heading', { name: 'Hello Synthetic' });
    expect(screen.getAllByText('Synthetic Consultancy').length).toBeGreaterThan(0);
    const tabs = screen.getAllByRole('navigation', { name: 'Portal pages' });
    const tabBar = tabs.at(-1);
    if (!tabBar) throw new Error('No tab bar');
    expect(within(tabBar).getByRole('link', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(tabBar).getByRole('link', { name: 'More' })).toBeInTheDocument();
  });

  it('says Nepali text is being reviewed when the student chose Nepali', async () => {
    signedIn({
      'GET /portal/me': ok({ ...syntheticMe, preferredLanguage: 'ne' }),
      'GET /portal/home': ok(syntheticHome),
    });
    renderApp('/home');
    expect(await screen.findByRole('note')).toHaveTextContent('Nepali text is being reviewed');
  });

  it('returns to sign-in when a read finds the session has ended', async () => {
    const api = signedIn({ 'GET /portal/home': ok(syntheticHome) });
    const { router } = renderApp('/home');
    await screen.findByRole('heading', { name: 'Hello Synthetic' });
    api.answer('GET /portal/applications', apiError('unauthenticated'));
    await router.navigate({ to: '/applications' });
    expect(
      await screen.findByText('You were signed out. Sign in again to continue.'),
    ).toBeInTheDocument();
    // Known from the session check alone, as after a reload: nothing was remembered before.
    expect(router.state.location.pathname).toBe(`/sign-in/${ORG_ID}`);
  });

  it('shows the not-found page for an unknown address', async () => {
    signedIn();
    renderApp('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});

describe('home', () => {
  it('lists the next steps, each linking to the page that resolves it', async () => {
    signedIn({ 'GET /portal/home': ok(syntheticHome) });
    renderApp('/home');
    expect(await screen.findByRole('link', { name: 'Documents to upload: 3' })).toHaveAttribute(
      'href',
      '/documents',
    );
    expect(
      screen.getByRole('link', { name: 'Read and sign your service agreement' }),
    ).toHaveAttribute('href', '/agreement');
  });

  it('shows the stage, the counsellor and the latest message', async () => {
    signedIn({ 'GET /portal/home': ok(syntheticHome) });
    renderApp('/home');
    expect(await screen.findByText('Step 2 of 7: Documents')).toBeInTheDocument();
    expect(screen.getByText('Your counsellor: Synthetic Counsellor')).toBeInTheDocument();
    expect(screen.getByText('Synthetic reply from the counsellor.')).toBeInTheDocument();
  });

  it('says there is nothing to do, with a picture, when no step is open', async () => {
    signedIn({ 'GET /portal/home': ok(emptyHome) });
    renderApp('/home');
    const empty = await screen.findByRole('heading', { name: 'Nothing to do right now' });
    expect(empty.parentElement?.querySelector('svg')).not.toBeNull();
    expect(screen.getByText('Your file is closed: Withdrawn')).toBeInTheDocument();
    expect(screen.getByText('A counsellor has not been assigned yet.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No messages yet' })).toBeInTheDocument();
  });
});

describe('applications', () => {
  it('shows each application and its visa stage in plain words', async () => {
    signedIn({ 'GET /portal/applications': ok(syntheticApplications) });
    renderApp('/applications');
    expect(await screen.findByText('Synthetic Diploma')).toBeInTheDocument();
    expect(screen.getByText('Offer with conditions')).toBeInTheDocument();
    expect(screen.getByText('Not started')).toBeInTheDocument();
    expect(screen.getByText('Lodged')).toBeInTheDocument();
    expect(screen.getByText('Starts February 2027')).toBeInTheDocument();
  });

  it('says when there are none yet', async () => {
    signedIn({ 'GET /portal/applications': ok({ items: [] }) });
    renderApp('/applications');
    expect(await screen.findByRole('heading', { name: 'No applications yet' })).toBeInTheDocument();
  });
});
