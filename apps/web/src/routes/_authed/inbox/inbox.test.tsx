import { chooseOption, chooseSegment } from '@aos/ui/test';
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
  CLOSED_WINDOW,
  CONVERSATION,
  CONVERSATION_ID,
  CONVERSATION_PATH,
  CONVERSATION_ROW,
  CONVERSATIONS_PATH,
  DEFAULT_LIST,
  HELD_LIST,
  message,
} from '@/test/synthetic-inbox';
import { illustrationIn, LOOKUPS, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const SEARCH = `POST ${CONVERSATIONS_PATH}/search`;

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [HELD_LIST]: page([]),
    [DEFAULT_LIST]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('inbox list', () => {
  it('shows the loading state while the conversations load', async () => {
    fakeApi(routes({ [DEFAULT_LIST]: 'never' }));
    renderApp('/inbox');
    expect(
      await screen.findByRole('status', { name: 'Loading conversations' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('says there are no conversations yet, with a picture', async () => {
    fakeApi(routes());
    renderApp('/inbox');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No conversations yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state without the server’s words, and tries again', async () => {
    const api = fakeApi(routes({ [DEFAULT_LIST]: apiError('internal') }));
    renderApp('/inbox');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }, FIRST_RENDER_WAIT));
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    await waitFor(() => expect(api.callsTo(DEFAULT_LIST).length).toBeGreaterThan(1));
  });

  it('lists conversations with unread count, a document marker, the window and the assignee', async () => {
    fakeApi(
      routes({
        [DEFAULT_LIST]: page([{ ...CONVERSATION_ROW, unreadCount: 3, documentReceived: true }]),
      }),
    );
    renderApp('/inbox');
    const list = await screen.findByRole('list', { name: 'Conversations' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText('Synthetic Contact')).toBeInTheDocument();
    expect(within(list).getByText('3 unread')).toBeInTheDocument();
    expect(within(list).getByText('Document received')).toBeInTheDocument();
    expect(within(list).getByText(/Synthetic Counsellor · Replies until/)).toBeInTheDocument();
  });

  it('asks for the conversations assigned to me when I choose Mine', async () => {
    const mine = `GET ${CONVERSATIONS_PATH}?view=mine&status=open`;
    fakeApi(routes({ [mine]: page([]) }));
    renderApp('/inbox');
    await screen.findByRole('heading', { name: 'No conversations yet' }, FIRST_RENDER_WAIT);
    chooseSegment('Mine');
    const heading = await screen.findByRole('heading', { name: 'Nothing assigned to you' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('opens the inbox for a documentation officer, who answers their students there', async () => {
    const api = fakeApi(
      routes({ 'GET /auth/session': ok(sessionAs({ role: 'documentation_officer' })) }),
    );
    renderApp('/inbox');
    await screen.findByRole('heading', { name: 'No conversations yet' }, FIRST_RENDER_WAIT);
    expect(api.callsTo(DEFAULT_LIST)).toHaveLength(1);
  });

  it('tells finance the inbox is not for their role, without asking the API', async () => {
    const api = fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) }));
    renderApp('/inbox');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo(DEFAULT_LIST)).toHaveLength(0);
  });
});

const MESSAGES = `GET ${CONVERSATION_PATH}/messages`;
const NOTES = `GET ${CONVERSATION_PATH}/notes`;
const DETAIL = `GET ${CONVERSATION_PATH}`;
const SEND = `POST ${CONVERSATION_PATH}/messages`;
const READ = `POST ${CONVERSATION_PATH}/read`;

function threadRoutes(overrides: Record<string, unknown> = {}) {
  return routes({
    [DEFAULT_LIST]: page([CONVERSATION_ROW]),
    [DETAIL]: ok(CONVERSATION),
    [MESSAGES]: page([message()]),
    [NOTES]: page([]),
    [READ]: ok({ conversationId: CONVERSATION_ID }),
    ...overrides,
  });
}

describe('inbox conversation', () => {
  it('shows the loading state while the conversation loads', async () => {
    fakeApi(threadRoutes({ [DETAIL]: 'never' }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    expect(
      await screen.findByRole('status', { name: 'Loading the conversation' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('says a conversation is not available, with a picture', async () => {
    fakeApi(threadRoutes({ [DETAIL]: apiError('not_found') }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'This conversation is not available' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows messages with who sent them and the delivery state in words', async () => {
    fakeApi(
      threadRoutes({
        [MESSAGES]: page([
          message({
            id: '00000000000000000000f502',
            direction: 'outbound',
            text: 'Synthetic reply: yes, July is open.',
            deliveryState: 'failed',
            failure: { code: 'send_interrupted', metaErrorCode: null },
            sentBy: { id: 'synthetic', name: 'Synthetic Counsellor' },
          }),
          message(),
        ]),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const messages = await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    expect(within(messages).getByText('Synthetic reply: yes, July is open.')).toBeInTheDocument();
    expect(within(messages).getByText('Not delivered')).toBeInTheDocument();
    expect(within(messages).getByText(/Sending was cut off/)).toBeInTheDocument();
    expect(within(messages).getByText('The contact')).toBeInTheDocument();
  });

  it('says a document arrived and never offers to open it', async () => {
    fakeApi(
      threadRoutes({
        [MESSAGES]: page([
          message({
            type: 'document',
            text: null,
            media: { mimeType: 'application/pdf', sizeBytes: 245_760 },
          }),
        ]),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const messages = await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    expect(
      within(messages).getByText(
        'A document arrived in chat. Ask them to upload it through the student portal.',
      ),
    ).toBeInTheDocument();
    expect(within(messages).getByText('240 KB')).toBeInTheDocument();
    expect(within(messages).queryByRole('link')).not.toBeInTheDocument();
  });

  it('says there are no messages yet, with a picture', async () => {
    fakeApi(threadRoutes({ [MESSAGES]: page([]) }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No messages yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state for messages without the server’s words', async () => {
    fakeApi(threadRoutes({ [MESSAGES]: apiError('internal') }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('marks unread messages read once the conversation is open', async () => {
    const api = fakeApi(threadRoutes({ [DETAIL]: ok({ ...CONVERSATION, unreadCount: 2 }) }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    await waitFor(() => expect(api.callsTo(READ)).toHaveLength(1), FIRST_RENDER_WAIT);
  });

  it('sends a text reply while the window is open and refreshes the thread', async () => {
    const api = fakeApi(
      threadRoutes({
        [SEND]: ok(
          message({ direction: 'outbound', deliveryState: 'queued', text: 'Synthetic reply' }),
        ),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const box = await screen.findByLabelText('Reply', {}, FIRST_RENDER_WAIT);
    expect(box).toHaveAccessibleDescription(/You can write freely until/);
    fireEvent.change(box, { target: { value: 'Synthetic reply: July is open.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.callsTo(SEND)).toHaveLength(1));
    expect(api.callsTo(SEND)[0]?.body).toEqual({
      kind: 'text',
      text: 'Synthetic reply: July is open.',
    });
    await waitFor(() => expect(api.callsTo(MESSAGES).length).toBeGreaterThan(1));
  });

  it('asks for a message before sending', async () => {
    const api = fakeApi(threadRoutes());
    renderApp(`/inbox/${CONVERSATION_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }, FIRST_RENDER_WAIT));
    expect(screen.getByLabelText('Reply')).toHaveAccessibleDescription(/Write the message first\./);
    expect(api.callsTo(SEND)).toHaveLength(0);
  });

  it('explains a closed window and offers to record the opt-in, with no text box', async () => {
    fakeApi(threadRoutes({ [DETAIL]: ok(CLOSED_WINDOW) }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    expect(
      await screen.findByText(/The 24-hour reply window closed on/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Reply')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record opt-in' }));
    expect(await screen.findByRole('dialog', { name: 'Record opt-in' })).toBeInTheDocument();
  });

  it('explains why the upload link is blocked and points to the Portal tab', async () => {
    fakeApi(
      threadRoutes({
        [DETAIL]: ok({
          ...CONVERSATION,
          uploadLink: { available: false, blockedBy: 'portal_account_missing' },
        }),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    expect(
      await screen.findByText(/This student has no portal account yet/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send upload link' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the Portal tab' })).toHaveAttribute(
      'href',
      `/students/${CONVERSATION.link?.id ?? ''}/portal`,
    );
  });

  it('sends the upload link only after confirming', async () => {
    const UPLOAD = `POST ${CONVERSATION_PATH}/upload-link`;
    const api = fakeApi(
      threadRoutes({ [UPLOAD]: ok(message({ direction: 'outbound', deliveryState: 'queued' })) }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send upload link' }, FIRST_RENDER_WAIT),
    );
    expect(api.callsTo(UPLOAD)).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Send link' }));
    await waitFor(() => expect(api.callsTo(UPLOAD)).toHaveLength(1));
  });

  it('adds a note and refreshes the notes', async () => {
    const ADD_NOTE = `POST ${CONVERSATION_PATH}/notes`;
    const api = fakeApi(
      threadRoutes({
        [ADD_NOTE]: ok({
          id: 'synthetic-note',
          text: 'Synthetic note',
          author: null,
          createdAt: '2026-12-09T09:00:00.000Z',
        }),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    chooseSegment('Notes');
    const heading = await screen.findByRole('heading', { name: 'No notes yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Internal note'), {
      target: { value: 'Synthetic note: called back about July.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(api.callsTo(ADD_NOTE)).toHaveLength(1));
    expect(api.callsTo(ADD_NOTE)[0]?.body).toEqual({
      text: 'Synthetic note: called back about July.',
    });
    await waitFor(() => expect(api.callsTo(NOTES).length).toBeGreaterThan(1));
  });
});

describe('inbox views and search', () => {
  it('asks for conversations awaiting a reply when I choose Needs reply', async () => {
    const needsReply = `GET ${CONVERSATIONS_PATH}?view=needs_reply&status=open`;
    const api = fakeApi(routes({ [needsReply]: page([]) }));
    renderApp('/inbox');
    await screen.findByRole('heading', { name: 'No conversations yet' }, FIRST_RENDER_WAIT);
    chooseSegment('Needs reply');
    const heading = await screen.findByRole('heading', { name: 'Nobody is waiting for a reply' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(api.callsTo(needsReply)).toHaveLength(1);
    expect(screen.queryByRole('radiogroup', { name: 'Open or closed' })).not.toBeInTheDocument();
  });

  it('marks a row that waits for a reply and names a voice message in words', async () => {
    fakeApi(
      routes({
        [DEFAULT_LIST]: page([{ ...CONVERSATION_ROW, lastInboundType: 'audio' }]),
      }),
    );
    renderApp('/inbox');
    const list = await screen.findByRole('list', { name: 'Conversations' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText('Needs reply')).toBeInTheDocument();
    expect(within(list).getByText('Sent a voice message')).toBeInTheDocument();
  });

  it('searches by name in a request body, never in the address', async () => {
    const api = fakeApi(
      routes({
        [SEARCH]: ok({ items: [{ ...CONVERSATION_ROW, status: 'closed' }], nextCursor: null }),
      }),
    );
    renderApp('/inbox');
    await screen.findByRole('heading', { name: 'No conversations yet' }, FIRST_RENDER_WAIT);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search conversations' }), {
      target: { value: 'Synthetic' },
    });
    const list = await screen.findByRole('list', { name: 'Conversations' });
    expect(within(list).getByText('Closed')).toBeInTheDocument();
    expect(api.callsTo(SEARCH)[0]?.body).toEqual({ text: 'Synthetic', limit: 25 });
    expect(api.calls.some((call) => call.path.includes('Synthetic'))).toBe(false);
    expect(window.location.href).not.toContain('Synthetic');
  });

  it('says when no conversation matches the search, with a picture', async () => {
    fakeApi(routes({ [SEARCH]: page([]) }));
    renderApp('/inbox');
    await screen.findByRole('heading', { name: 'No conversations yet' }, FIRST_RENDER_WAIT);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search conversations' }), {
      target: { value: 'Nobody' },
    });
    const heading = await screen.findByRole('heading', { name: 'No conversation matches' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('says replies from the phone app do not appear here yet', async () => {
    fakeApi(routes());
    renderApp('/inbox');
    expect(
      await screen.findByText(
        'Replies typed in the WhatsApp Business app on the phone do not appear here yet.',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });
});

const OLDER = message({ id: '00000000000000000000f5a1', text: 'Synthetic first question' });
const NEWER = message({
  id: '00000000000000000000f5a2',
  direction: 'outbound',
  text: 'Synthetic latest reply',
  deliveryState: 'read',
  sentAt: '2026-12-09T09:00:00.000Z',
});

describe('reading a conversation', () => {
  it('reads oldest first with the reply box under the latest, and opens scrolled to it', async () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    // The API sends the newest first.
    fakeApi(threadRoutes({ [MESSAGES]: page([NEWER, OLDER]) }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const messages = await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    const first = within(messages).getByText('Synthetic first question');
    const latest = within(messages).getByText('Synthetic latest reply');
    const reply = screen.getByLabelText('Reply');
    expect(first.compareDocumentPosition(latest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(latest.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    for (const target of scroll.mock.contexts as HTMLElement[]) {
      expect(reply.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('scrolls to the latest message after the router has restored the page scroll', async () => {
    const restore = vi.spyOn(window, 'scrollTo');
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    fakeApi(threadRoutes({ [MESSAGES]: page([NEWER, OLDER]) }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    await waitFor(() => expect(restore).toHaveBeenCalled());
    await waitFor(() => {
      const lastRestore = Math.max(...restore.mock.invocationCallOrder);
      expect(Math.max(...scroll.mock.invocationCallOrder)).toBeGreaterThan(lastRestore);
    });
  });

  it('puts earlier messages above when I ask for them', async () => {
    const EARLIER = message({ id: '00000000000000000000f5a0', text: 'Synthetic earliest hello' });
    fakeApi(
      threadRoutes({
        [MESSAGES]: ok({ items: [NEWER, OLDER], nextCursor: 'synthetic-cursor' }),
        [`${MESSAGES}?cursor=synthetic-cursor`]: page([EARLIER]),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show earlier messages' }, FIRST_RENDER_WAIT),
    );
    const messages = screen.getByRole('list', { name: 'Messages' });
    const earliest = await within(messages).findByText('Synthetic earliest hello');
    const first = within(messages).getByText('Synthetic first question');
    expect(earliest.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['audio', 'A voice message arrived. Listen to it on the office WhatsApp phone.'],
    [
      'other',
      'This message type cannot be shown here. Open the chat on the office WhatsApp phone.',
    ],
  ] as const)('says what to do with a %s message', async (type, sentence) => {
    fakeApi(threadRoutes({ [MESSAGES]: page([message({ type, text: null })]) }));
    renderApp(`/inbox/${CONVERSATION_ID}`);
    const messages = await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    expect(within(messages).getByText(sentence)).toBeInTheDocument();
  });

  it('clears the document notice only after confirming, with the reason chosen', async () => {
    const HANDLED = `POST ${CONVERSATION_PATH}/document-handled`;
    const api = fakeApi(
      threadRoutes({
        [DETAIL]: ok({ ...CONVERSATION, documentReceived: true }),
        [HANDLED]: ok({ conversationId: CONVERSATION_ID }),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Mark as handled' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Mark the document as handled' });
    await chooseOption(
      within(dialog).getByLabelText('Reason'),
      'They already uploaded it in the portal',
    );
    expect(api.callsTo(HANDLED)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as handled' }));
    await waitFor(() => expect(api.callsTo(HANDLED)).toHaveLength(1));
    expect(api.callsTo(HANDLED)[0]?.body).toEqual({ reason: 'already_uploaded' });
  });

  it('says no opt-in is recorded only once the window has closed', async () => {
    fakeApi(threadRoutes());
    renderApp(`/inbox/${CONVERSATION_ID}`);
    await screen.findByLabelText('Reply', {}, FIRST_RENDER_WAIT);
    expect(screen.queryByText('No opt-in recorded')).not.toBeInTheDocument();
  });

  it('shows who recorded each opt-in and opt-out, how and when', async () => {
    fakeApi(
      threadRoutes({
        [DETAIL]: ok({
          ...CLOSED_WINDOW,
          optInHistory: [
            {
              kind: 'opt_out',
              source: null,
              agreedAt: null,
              recordedBy: { id: 'synthetic-a', name: 'Synthetic Counsellor' },
              recordedAt: '2026-12-08T10:00:00.000Z',
            },
            {
              kind: 'opt_in',
              source: 'phone_call',
              agreedAt: '2026-12-01T10:00:00.000Z',
              recordedBy: null,
              recordedAt: '2026-12-02T10:00:00.000Z',
            },
          ],
        }),
      }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    expect(
      await screen.findByText('No opt-in recorded', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    const history = screen.getByRole('list', { name: 'Opt-in history', hidden: true });
    expect(within(history).getByText('Opted out')).toBeInTheDocument();
    expect(within(history).getByText(/Opted in: Phone call, agreed on/)).toBeInTheDocument();
    expect(within(history).getByText(/Recorded by Synthetic Counsellor/)).toBeInTheDocument();
  });

  it('lets a documentation officer read, reply and add notes, but not assign, link or ask AI', async () => {
    fakeApi(
      threadRoutes({ 'GET /auth/session': ok(sessionAs({ role: 'documentation_officer' })) }),
    );
    renderApp(`/inbox/${CONVERSATION_ID}`);
    await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
    expect(screen.getByLabelText('Reply')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Manage this conversation' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suggest a reply' })).not.toBeInTheDocument();
    chooseSegment('Notes');
    expect(await screen.findByLabelText('Internal note')).toBeInTheDocument();
  });
});
