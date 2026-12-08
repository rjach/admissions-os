import { chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
  message,
} from '@/test/synthetic-inbox';
import { illustrationIn, LOOKUPS, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [DEFAULT_LIST]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('inbox list', () => {
  it('shows a skeleton while the conversations load', async () => {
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
    expect(within(list).getByText(/Synthetic Counsellor · Reply window open/)).toBeInTheDocument();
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
  it('shows a skeleton while the conversation loads', async () => {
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
        'A document arrived in chat. Ask the student to use the upload link.',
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
