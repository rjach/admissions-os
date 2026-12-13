import { chooseSegment } from '@aos/ui/test';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiError,
  fill,
  financeSession,
  NEVER,
  ownerSession,
  press,
  renderApp,
} from '@/test/render-app';
import {
  activeSupportRequest,
  ORG_ID,
  page,
  SUPPORT_REQUEST_ID,
  supportRequest,
  tenantDetail,
} from '@/test/synthetic/fixtures';

const path = `/tenants/${ORG_ID}/support`;
const listKey = `GET /admin/tenants/${ORG_ID}/support-requests`;
const api = {
  'GET /admin/auth/session': { body: ownerSession },
  [`GET /admin/tenants/${ORG_ID}`]: { body: tenantDetail },
  [listKey]: { body: page([supportRequest]) },
};
const SYNTHETIC_CODE = 'ABCD-EFGH-JKMN';

afterEach(() => {
  vi.useRealTimers();
});

describe('support access tab', () => {
  it('shows the loading state while requests load', async () => {
    renderApp(path, { ...api, [listKey]: NEVER });
    expect(await screen.findByLabelText('Loading support requests')).toBeInTheDocument();
  });

  it('shows the error state', async () => {
    renderApp(path, { ...api, [listKey]: apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('refuses the tab to finance', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: financeSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('shows the empty state with the way to ask', async () => {
    renderApp(path, { ...api, [listKey]: { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No support requests' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask for access' })).toBeInTheDocument();
  });

  it.each([
    [supportRequest, 'Waiting for the owner'],
    [activeSupportRequest, 'Approved until 09:05 UTC'],
    [{ ...supportRequest, state: 'denied' }, 'Denied by the owner'],
    [{ ...supportRequest, state: 'ended', endedBy: 'member' }, 'Ended by the organisation'],
    [{ ...activeSupportRequest, state: 'expired' }, 'Expired'],
  ])('shows the state of a request: %#', async (request, words) => {
    renderApp(path, { ...api, [listKey]: { body: page([request]) } });
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('needs a reason of ten characters and sends the length chosen', async () => {
    const { changes } = renderApp(path, {
      ...api,
      [listKey]: { body: page([]) },
      [listKey.replace('GET', 'POST')]: {
        body: { organisationId: ORG_ID, requestId: SUPPORT_REQUEST_ID },
      },
    });
    await screen.findByRole('heading', { name: 'No support requests' });
    press('Ask for access');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('owner reads this');
    fill('Reason', 'Too short');
    press(/^Ask for access$/);
    expect(await within(dialog).findByText(/at least 10 characters/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
    fill('Reason', 'Owner asked about a missing checklist item');
    chooseSegment('2 hours');
    press(/^Ask for access$/);
    expect(await screen.findByText('Access requested')).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({
      reason: 'Owner asked about a missing checklist item',
      durationMinutes: 120,
    });
  });

  it('hides asking again while a request is open', async () => {
    renderApp(path, api);
    expect(await screen.findByText(/One request is open/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask for access' })).not.toBeInTheDocument();
  });

  it('offers open session only to the person who asked', async () => {
    const someoneElse = { ...activeSupportRequest, requestedByStaffId: 'a00000000000000000000009' };
    renderApp(path, { ...api, [listKey]: { body: page([someoneElse]) } });
    await screen.findByText('Approved until 09:05 UTC');
    expect(screen.queryByRole('button', { name: 'Open session' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End' })).toBeInTheDocument();
  });

  it('shows the code once, counts down, and forgets it when closed', async () => {
    const { sent } = renderApp(path, {
      ...api,
      [listKey]: { body: page([activeSupportRequest]) },
      [`POST /admin/tenants/${ORG_ID}/support-requests/${SUPPORT_REQUEST_ID}/open`]: () => ({
        body: {
          organisationId: ORG_ID,
          requestId: SUPPORT_REQUEST_ID,
          code: SYNTHETIC_CODE,
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
          signInUrl: 'https://app.synthetic.invalid/support/sign-in',
        },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Open session' }));
    expect(await screen.findByText(/It works once, for 2 minutes\./)).toBeInTheDocument();
    fill('Reason', 'Checking the checklist the owner asked about');
    press('Get code');
    expect(await screen.findByLabelText('One-time code')).toHaveTextContent(SYNTHETIC_CODE);
    const signIn = screen.getByRole('link', {
      name: 'https://app.synthetic.invalid/support/sign-in',
    });
    expect(signIn).toHaveAttribute('href', 'https://app.synthetic.invalid/support/sign-in');
    expect(signIn).toHaveAttribute('target', '_blank');
    expect(signIn).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/Works for [12]:\d\d more/)).toBeInTheDocument();
    expect(sent.every((request) => !request.search.includes(SYNTHETIC_CODE))).toBe(true);
    press('Done');
    expect(screen.queryByText(SYNTHETIC_CODE)).not.toBeInTheDocument();
    press('Open session');
    expect(await screen.findByRole('button', { name: 'Get code' })).toBeInTheDocument();
    expect(screen.queryByText(SYNTHETIC_CODE)).not.toBeInTheDocument();
  });

  it('hides the code when its two minutes are up', async () => {
    renderApp(path, {
      ...api,
      [listKey]: { body: page([activeSupportRequest]) },
      [`POST /admin/tenants/${ORG_ID}/support-requests/${SUPPORT_REQUEST_ID}/open`]: () => ({
        body: {
          organisationId: ORG_ID,
          requestId: SUPPORT_REQUEST_ID,
          code: SYNTHETIC_CODE,
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
          signInUrl: 'https://app.synthetic.invalid/support/sign-in',
        },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Open session' }));
    fill('Reason', 'Checking the checklist the owner asked about');
    // Only the countdown's interval and the clock are faked; Testing Library still waits for real.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    press('Get code');
    await screen.findByLabelText('One-time code');
    act(() => {
      vi.advanceTimersByTime(121_000);
    });
    expect(screen.queryByText(SYNTHETIC_CODE)).not.toBeInTheDocument();
    expect(screen.getByText(/This code has run out/)).toBeInTheDocument();
  });

  it('ends access with a reason', async () => {
    const { changes } = renderApp(path, {
      ...api,
      [listKey]: { body: page([activeSupportRequest]) },
      [`POST /admin/tenants/${ORG_ID}/support-requests/${SUPPORT_REQUEST_ID}/end`]: {
        body: { organisationId: ORG_ID, requestId: SUPPORT_REQUEST_ID },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'End' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('stops at once');
    fill('Reason', 'Question answered on the call');
    fireEvent.click(within(dialog).getByRole('button', { name: 'End access' }));
    expect(await screen.findByText('Support access ended')).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({ reason: 'Question answered on the call' });
  });
});
