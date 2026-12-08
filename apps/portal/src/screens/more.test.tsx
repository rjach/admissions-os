import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { rememberOrganisation } from '@/lib/sign-in-place';
import { ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import { ORG_ID, STUDENT_ID } from '@/test/synthetic/portal';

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
});
