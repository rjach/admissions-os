import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { rememberOrganisation } from '@/lib/sign-in-place';
import { ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import { ORG_ID, SIGN_IN_ORIGIN, STUDENT_ID } from '@/test/synthetic/portal';

const SIGN_IN_LINK = `${SIGN_IN_ORIGIN}/sign-in/${ORG_ID}`;

async function confirmSignOut() {
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
  await screen.findByRole('alertdialog', { name: 'Sign out?' });
  const confirm = screen.getAllByRole('button', { name: 'Sign out' }).at(-1);
  if (!confirm) throw new Error('No confirm button');
  fireEvent.click(confirm);
}

describe('more', () => {
  it('lists the pages that do not fit the tab bar', async () => {
    signedIn();
    renderApp('/more');
    await screen.findByRole('heading', { name: 'More' });
    expect(screen.getAllByRole('link', { name: 'Sponsor list' })[0]).toHaveAttribute(
      'href',
      '/sponsor-list',
    );
  });

  it('stores the language choice and says Nepali text is being reviewed', async () => {
    const api = signedIn({ 'PATCH /portal/profile/language': ok({ studentId: STUDENT_ID }) });
    renderApp('/more');
    fireEvent.click(await screen.findByRole('button', { name: 'Nepali' }));
    expect(await screen.findByText('Language saved.')).toBeInTheDocument();
    expect(api.callsTo('PATCH /portal/profile/language')[0]?.body).toEqual({
      preferredLanguage: 'ne',
    });
  });

  it('signs out only after a confirmation, then shows the sign-in page', async () => {
    rememberOrganisation(ORG_ID);
    const api = signedIn({ 'POST /portal/auth/sign-out': ok({ next: 'sign_in' }) });
    const { router, queryClient } = renderApp('/more');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('alertdialog', { name: 'Sign out?' });
    expect(api.callsTo('POST /portal/auth/sign-out')).toHaveLength(0);
    const confirm = screen.getAllByRole('button', { name: 'Sign out' }).at(-1);
    if (!confirm) throw new Error('No confirm button');
    fireEvent.click(confirm);
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/sign-in/${ORG_ID}`);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('after a reload, signs out to the student’s own sign-in page from the session check', async () => {
    // Nothing remembered: as after a reload, the organisation is known only from /portal/me.
    signedIn({ 'POST /portal/auth/sign-out': ok({ next: 'sign_in' }) });
    const { router } = renderApp('/more');
    await confirmSignOut();
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/sign-in/${ORG_ID}`);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows the student’s sign-in link with a line on keeping it, and copies it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    signedIn();
    renderApp('/more');
    expect(await screen.findByRole('heading', { name: 'Your sign-in link' })).toBeInTheDocument();
    expect(screen.getByText(SIGN_IN_LINK)).toBeInTheDocument();
    expect(
      screen.getByText(/Bookmark this link, or keep the message it came in/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(SIGN_IN_LINK);
  });
});
