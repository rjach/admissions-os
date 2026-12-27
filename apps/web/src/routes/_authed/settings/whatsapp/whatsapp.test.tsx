import { chooseOption, openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  APPROVED_TEMPLATE,
  ATTEMPT_ID,
  CHANNEL_ID,
  NUMBER,
  SETTINGS,
  SYNC_DONE,
} from '@/test/synthetic-inbox';
import { BRANCH_ID, illustrationIn, LOOKUPS } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const SETTINGS_GET = 'GET /settings/whatsapp';
const SYNC_GET = `GET /settings/whatsapp/templates/sync/${CHANNEL_ID}`;
const CONNECT = 'POST /settings/whatsapp/connect';
const COMPLETE = 'POST /settings/whatsapp/connect/complete';
const DISCONNECT = 'POST /settings/whatsapp/disconnect';
const SYNC = 'POST /settings/whatsapp/templates/sync';
const TEMPLATES_GET = `GET /settings/whatsapp/templates?channelAccountId=${CHANNEL_ID}`;
const EMPTY_PAGE = { items: [], nextCursor: null };
/** Longer than the two-second poll of a running sync. */
const SYNC_POLL_WAIT = { timeout: 5000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [SETTINGS_GET]: ok(SETTINGS),
    [SYNC_GET]: ok(SYNC_DONE),
    [TEMPLATES_GET]: ok(EMPTY_PAGE),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('WhatsApp settings', () => {
  it('says replies from the phone app do not appear in the inbox yet', async () => {
    fakeApi(routes());
    renderApp('/settings/whatsapp');
    expect(
      await screen.findByText(
        'Replies typed in the WhatsApp Business app on the phone do not appear here yet.',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('shows the loading state while the settings load', async () => {
    fakeApi(routes({ [SETTINGS_GET]: 'never' }));
    renderApp('/settings/whatsapp');
    expect(
      await screen.findByRole('status', { name: 'Loading WhatsApp settings' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [SETTINGS_GET]: apiError('internal') }));
    renderApp('/settings/whatsapp');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('says WhatsApp is not set up on this server, with a picture and no connect button', async () => {
    fakeApi(routes({ [SETTINGS_GET]: ok({ ...SETTINGS, available: false, numbers: [] }) }));
    renderApp('/settings/whatsapp');
    const heading = await screen.findByRole(
      'heading',
      { name: 'WhatsApp is not set up on this server yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect a number' })).not.toBeInTheDocument();
  });

  it('says no number is connected, with a picture', async () => {
    fakeApi(routes({ [SETTINGS_GET]: ok({ ...SETTINGS, numbers: [] }) }));
    renderApp('/settings/whatsapp');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No number connected' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('lists the numbers with their office and template status', async () => {
    fakeApi(routes());
    renderApp('/settings/whatsapp');
    const list = await screen.findByRole('list', { name: 'WhatsApp numbers' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText(NUMBER.displayNumber)).toBeInTheDocument();
    expect(within(list).getByText('Connected')).toBeInTheDocument();
    expect(
      await within(list).findByText('Enquiries go to Synthetic Town Office'),
    ).toBeInTheDocument();
    expect(await within(list).findByText(/3 templates, last fetched/)).toBeInTheDocument();
  });

  it('shows a counsellor the numbers without connect or manage actions', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) }));
    renderApp('/settings/whatsapp');
    await screen.findByRole('list', { name: 'WhatsApp numbers' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Connect a number' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `Manage ${NUMBER.displayNumber}` }),
    ).not.toBeInTheDocument();
  });

  it('opens Meta’s dialog in a popup for the chosen office', async () => {
    const dialogUrl = 'https://meta.synthetic.invalid/dialog/oauth?state=synthetic';
    const popup = { closed: false, opener: {}, location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    const api = fakeApi(
      routes({
        [CONNECT]: ok({ attemptId: ATTEMPT_ID, dialogUrl, expiresAt: '2026-12-09T09:10:00.000Z' }),
      }),
    );
    renderApp('/settings/whatsapp');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Connect a number' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Connect a WhatsApp number' });
    await chooseOption(within(dialog).getByLabelText('Office'), 'Synthetic Town Office');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue to Meta' }));
    await waitFor(() => expect(popup.location.href).toBe(dialogUrl));
    expect(open).toHaveBeenCalledTimes(1);
    expect(popup.opener).toBeNull();
    expect(api.callsTo(CONNECT)[0]?.body).toEqual({ branchId: BRANCH_ID });
  });

  it('disconnects a number only after a confirmation that names it', async () => {
    const api = fakeApi(routes({ [DISCONNECT]: ok({ channelAccountId: CHANNEL_ID }) }));
    renderApp('/settings/whatsapp');
    openMenu(
      await screen.findByRole(
        'button',
        { name: `Manage ${NUMBER.displayNumber}` },
        FIRST_RENDER_WAIT,
      ),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: `Disconnect ${NUMBER.displayNumber}`,
    });
    expect(api.callsTo(DISCONNECT)).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(api.callsTo(DISCONNECT)).toHaveLength(1));
    expect(api.callsTo(DISCONNECT)[0]?.body).toEqual({ channelAccountId: CHANNEL_ID });
  });

  it('starts a template fetch and shows that it is running', async () => {
    const api = fakeApi(routes({ [SYNC]: ok({ ...SYNC_DONE, status: 'queued' }) }));
    renderApp('/settings/whatsapp');
    openMenu(
      await screen.findByRole(
        'button',
        { name: `Manage ${NUMBER.displayNumber}` },
        FIRST_RENDER_WAIT,
      ),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Fetch templates from Meta' }));
    await waitFor(() => expect(api.callsTo(SYNC)).toHaveLength(1));
    expect(await screen.findByText('Fetching templates from Meta')).toBeInTheDocument();
  });
});

/** The row at this position, failing the test when it is missing. */
function rowAt(rows: HTMLElement[], index: number): HTMLElement {
  const row = rows[index];
  if (!row) throw new Error(`Expected a row at ${String(index)}`);
  return row;
}

describe('a connected number’s templates', () => {
  const listName = `Templates of ${NUMBER.displayNumber}`;

  it('shows the loading state while the templates load', async () => {
    fakeApi(routes({ [TEMPLATES_GET]: 'never' }));
    renderApp('/settings/whatsapp');
    expect(
      await screen.findByRole(
        'status',
        { name: `Loading the templates of ${NUMBER.displayNumber}` },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('says there are no templates yet, with a picture', async () => {
    fakeApi(routes());
    renderApp('/settings/whatsapp');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No templates yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByText('Fetch them from Meta.')).toBeInTheDocument();
  });

  it('shows an error without the server’s words, and tries again', async () => {
    const api = fakeApi(routes({ [TEMPLATES_GET]: apiError('internal') }));
    renderApp('/settings/whatsapp');
    const retry = await screen.findByRole('button', { name: 'Try again' }, FIRST_RENDER_WAIT);
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    api.answer(TEMPLATES_GET, ok({ items: [APPROVED_TEMPLATE], nextCursor: null }));
    fireEvent.click(retry);
    expect(await screen.findByRole('list', { name: listName })).toBeInTheDocument();
  });

  it('lists each template in words, with the wording warning when it has one', async () => {
    fakeApi(
      routes({
        [TEMPLATES_GET]: ok({
          items: [
            APPROVED_TEMPLATE,
            {
              ...APPROVED_TEMPLATE,
              id: '00000000000000000000f202',
              name: 'synthetic_offer',
              language: 'ne',
              category: 'marketing',
              status: 'pending',
              bodyText: 'Synthetic offer text.',
              parameterCount: 0,
              wordingWarning: ['inducement'],
            },
          ],
          nextCursor: null,
        }),
      }),
    );
    renderApp('/settings/whatsapp');
    const list = await screen.findByRole('list', { name: listName }, FIRST_RENDER_WAIT);
    const rows = within(list).getAllByRole('listitem');
    const plain = within(rowAt(rows, 0));
    const flagged = within(rowAt(rows, 1));
    expect(plain.getByText(APPROVED_TEMPLATE.name)).toBeInTheDocument();
    expect(plain.getByText('English')).toBeInTheDocument();
    expect(plain.getByText('Utility')).toBeInTheDocument();
    expect(plain.getByText('Approved')).toBeInTheDocument();
    expect(plain.getByText(APPROVED_TEMPLATE.bodyText)).toBeInTheDocument();
    expect(plain.queryByRole('note')).not.toBeInTheDocument();
    expect(flagged.getByText('Nepali')).toBeInTheDocument();
    expect(flagged.getByText('Marketing')).toBeInTheDocument();
    expect(flagged.getByText('Waiting for Meta’s review')).toBeInTheDocument();
    expect(
      within(flagged.getByRole('note')).getByText('An inducement, such as a gift or cashback'),
    ).toBeInTheDocument();
  });

  it('shows the next page when asked', async () => {
    const api = fakeApi(
      routes({
        [TEMPLATES_GET]: ok({ items: [APPROVED_TEMPLATE], nextCursor: 'synthetic-cursor' }),
        [`${TEMPLATES_GET}&cursor=synthetic-cursor`]: ok({
          items: [{ ...APPROVED_TEMPLATE, id: '00000000000000000000f203', name: 'synthetic_last' }],
          nextCursor: null,
        }),
      }),
    );
    renderApp('/settings/whatsapp');
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }, FIRST_RENDER_WAIT));
    expect(await screen.findByText('synthetic_last')).toBeInTheDocument();
    expect(api.callsTo(`${TEMPLATES_GET}&cursor=synthetic-cursor`)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('reads the list again when a sync finishes', async () => {
    const api = fakeApi(routes({ [SYNC_GET]: ok({ ...SYNC_DONE, status: 'running' }) }));
    renderApp('/settings/whatsapp');
    await screen.findByRole('heading', { name: 'No templates yet' }, FIRST_RENDER_WAIT);
    api.answer(TEMPLATES_GET, ok({ items: [APPROVED_TEMPLATE], nextCursor: null }));
    api.answer(SYNC_GET, ok({ ...SYNC_DONE, lastSyncedAt: '2026-12-09T10:00:00.000Z' }));
    expect(await screen.findByText(APPROVED_TEMPLATE.name, {}, SYNC_POLL_WAIT)).toBeInTheDocument();
    expect(api.callsTo(TEMPLATES_GET)).toHaveLength(2);
  });
});

describe('WhatsApp connect callback', () => {
  const CALLBACK = '/settings/whatsapp/callback';

  it('posts the code and state once, takes them out of the address, and shows the outcome', async () => {
    const api = fakeApi(
      routes({
        [COMPLETE]: ok({ attemptId: ATTEMPT_ID, status: 'queued' }),
        [SETTINGS_GET]: ok({
          ...SETTINGS,
          latestAttempt: {
            id: ATTEMPT_ID,
            status: 'connected',
            errorCode: null,
            connectedCount: 1,
            createdAt: '2026-12-09T09:00:00.000Z',
          },
        }),
      }),
    );
    const { router } = renderApp(`${CALLBACK}?code=SYNTHETIC-CODE-000&state=SYNTHETIC-STATE-000`);
    expect(
      await screen.findByRole('heading', { name: 'WhatsApp connected' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(api.callsTo(COMPLETE)).toHaveLength(1);
    expect(api.callsTo(COMPLETE)[0]?.body).toEqual({
      code: 'SYNTHETIC-CODE-000',
      state: 'SYNTHETIC-STATE-000',
    });
    expect(router.state.location.searchStr).toBe('');
    expect(router.state.location.href).not.toContain('SYNTHETIC-CODE-000');
  });

  it('says the request expired or was used, with a picture', async () => {
    fakeApi(routes({ [COMPLETE]: apiError('conflict') }));
    renderApp(`${CALLBACK}?code=SYNTHETIC-CODE-000&state=SYNTHETIC-STATE-000`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'The connection did not finish' },
      FIRST_RENDER_WAIT,
    );
    expect(screen.getByText(/has expired or was already used/)).toBeInTheDocument();
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('says the connection was cancelled when Meta sends an error, and posts nothing', async () => {
    const api = fakeApi(routes());
    renderApp(`${CALLBACK}?error=access_denied`);
    expect(
      await screen.findByRole('heading', { name: 'Connection cancelled' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(api.callsTo(COMPLETE)).toHaveLength(0);
  });

  it('shows a failed connection in plain words', async () => {
    fakeApi(
      routes({
        [COMPLETE]: ok({ attemptId: ATTEMPT_ID, status: 'queued' }),
        [SETTINGS_GET]: ok({
          ...SETTINGS,
          latestAttempt: {
            id: ATTEMPT_ID,
            status: 'failed',
            errorCode: 'no_numbers',
            connectedCount: 0,
            createdAt: '2026-12-09T09:00:00.000Z',
          },
        }),
      }),
    );
    renderApp(`${CALLBACK}?code=SYNTHETIC-CODE-000&state=SYNTHETIC-STATE-000`);
    expect(
      await screen.findByText(/Meta showed no WhatsApp number/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });
});
