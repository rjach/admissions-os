import {
  ORGANISATION_SUSPENDED_MESSAGE,
  SUPPORT_CONTACT,
  SUPPORT_EMAIL_HREF,
  SUPPORT_PHONE_HREF,
  SUPPORT_READ_ONLY_MESSAGE,
} from '@aos/shared';
import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { apiError, EMPTY_TODAY, fakeApi, ok, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { page } from '@/test/synthetic-records';
import { SECURITY_SETTINGS } from '@/test/synthetic-settings';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const SUSPENDED = sessionAs({ organisationStatus: 'suspended' });
const SUPPORT = sessionAs({ support: { accessEndsAt: '2026-12-10T12:00:00.000Z' } });

function today(session: ReturnType<typeof sessionAs>) {
  return { 'GET /auth/session': ok(session), 'GET /today': ok(EMPTY_TODAY) };
}

describe('the suspended banner', () => {
  it('says what still works and what is blocked, with billing for the owner', async () => {
    fakeApi(today(SUSPENDED));
    renderApp('/today');
    const banner = within(
      await screen.findByRole('region', { name: 'Account suspended' }, FIRST_RENDER_WAIT),
    );
    const text = banner.getByText(/account is suspended/);
    expect(text).toHaveTextContent(ORGANISATION_SUSPENDED_MESSAGE);
    expect(text).toHaveTextContent(/Reading, exporting, paying, receipts and refunds still work/);
    expect(text).toHaveTextContent(/New students, uploads and messages are paused/);
    expect(text).toHaveTextContent(/Students cannot upload or message in their portal/);
    expect(text).toHaveTextContent(/Incoming WhatsApp messages are kept/);
    expect(text).toHaveTextContent(/wait for someone to send or cancel them/);
    expect(banner.getByRole('link', { name: 'Go to billing' })).toHaveAttribute(
      'href',
      '/settings/billing',
    );
  });

  it.each(['owner', 'finance'] as const)(
    'gives the %s Admissions OS support’s email and phone as links',
    async (role) => {
      fakeApi(today(sessionAs({ organisationStatus: 'suspended', role })));
      renderApp('/today');
      const banner = within(
        await screen.findByRole('region', { name: 'Account suspended' }, FIRST_RENDER_WAIT),
      );
      expect(
        banner.getByText(/To restore the account, contact Admissions OS support/),
      ).toBeInTheDocument();
      expect(banner.getByRole('link', { name: SUPPORT_CONTACT.email })).toHaveAttribute(
        'href',
        SUPPORT_EMAIL_HREF,
      );
      expect(banner.getByRole('link', { name: SUPPORT_CONTACT.phone })).toHaveAttribute(
        'href',
        SUPPORT_PHONE_HREF,
      );
    },
  );

  it('offers no billing link or support contact to a counsellor', async () => {
    fakeApi(today(sessionAs({ organisationStatus: 'suspended', role: 'counsellor' })));
    renderApp('/today');
    const banner = within(
      await screen.findByRole('region', { name: 'Account suspended' }, FIRST_RENDER_WAIT),
    );
    expect(banner.queryByRole('link', { name: 'Go to billing' })).not.toBeInTheDocument();
    expect(banner.queryByRole('link', { name: SUPPORT_CONTACT.email })).not.toBeInTheDocument();
    expect(banner.getByText('Ask your organisation’s owner.')).toBeInTheDocument();
  });

  it('is not shown for an active organisation', async () => {
    fakeApi(today(sessionAs({})));
    renderApp('/today');
    await screen.findByRole('heading', { level: 1, name: 'Today' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('region', { name: 'Account suspended' })).not.toBeInTheDocument();
  });

  it('appears when a change is refused because the suspension landed while the app was open', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(sessionAs({})),
      'GET /settings/security': ok(SECURITY_SETTINGS),
      'GET /support-access-requests': page([]),
      'PUT /settings/security': apiError('organisation_suspended'),
    });
    renderApp('/settings/security');
    const form = within(
      await screen.findByRole('form', { name: 'Sessions and invites' }, FIRST_RENDER_WAIT),
    );
    await chooseOption(form.getByLabelText('Sign staff out after'), '8 hours');
    api.answer('GET /auth/session', ok(SUSPENDED));
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByRole('region', { name: 'Account suspended' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    // Said beside the form and once in a toast, in the API's safe words.
    await waitFor(() =>
      expect(screen.getAllByText(ORGANISATION_SUSPENDED_MESSAGE).length).toBeGreaterThan(1),
    );
  });
});

describe('the support session banner', () => {
  it('says the session is read only and when it ends', async () => {
    fakeApi(today(SUPPORT));
    renderApp('/today');
    const banner = within(
      await screen.findByRole('region', { name: 'Support session' }, FIRST_RENDER_WAIT),
    );
    expect(banner.getByText('Admissions OS support session. Read only.')).toBeInTheDocument();
    expect(banner.getByText(/Ends at/)).toBeInTheDocument();
  });

  it('says when it ends with the date and 24-hour time, as the support access list does', async () => {
    fakeApi(today(SUPPORT));
    renderApp('/today');
    const banner = within(
      await screen.findByRole('region', { name: 'Support session' }, FIRST_RENDER_WAIT),
    );
    expect(
      banner.getByText(/Ends at \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}\./),
    ).toBeInTheDocument();
  });

  it('signs out only after a confirmation, then returns to support sign-in', async () => {
    const api = fakeApi({
      ...today(SUPPORT),
      'POST /auth/sign-out': ok({ next: 'sign_in' }),
    });
    const { router } = renderApp('/today');
    const banner = within(
      await screen.findByRole('region', { name: 'Support session' }, FIRST_RENDER_WAIT),
    );
    fireEvent.click(banner.getByRole('button', { name: 'Sign out' }));
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'End the support session?' }),
    );
    expect(api.callsTo('POST /auth/sign-out')).toHaveLength(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/support/sign-in'));
  });

  it('offers support no export or deletion on the data page', async () => {
    fakeApi({
      'GET /auth/session': ok(SUPPORT),
      'GET /organisation-data-requests': page([]),
      'GET /retention-schedule': ok({ source: 's', enforced: false, editable: false, rows: [] }),
    });
    renderApp('/settings/data');
    await screen.findByRole('heading', { name: 'No requests yet' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Request an export' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ask to delete the organisation' }),
    ).not.toBeInTheDocument();
  });

  it('says plainly, in a toast, that support can only read when a change is refused', async () => {
    fakeApi({
      'GET /auth/session': ok(SUPPORT),
      'GET /settings/security': ok(SECURITY_SETTINGS),
      'GET /support-access-requests': page([]),
      'POST /support-access-requests/x/approve': apiError('support_read_only'),
    });
    const { queryClient } = renderApp('/settings/security');
    await screen.findByRole('region', { name: 'Support session' }, FIRST_RENDER_WAIT);
    // Any change refused for support, from any screen, says the same sentence.
    void queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationFn: () =>
          Promise.reject(new ApiError({ code: 'support_read_only', message: 'x', status: 403 })),
      })
      .execute(undefined)
      .catch(() => undefined);
    expect(await screen.findByText(SUPPORT_READ_ONLY_MESSAGE)).toBeInTheDocument();
  });
});
