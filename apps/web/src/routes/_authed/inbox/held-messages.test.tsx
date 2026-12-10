import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  CONVERSATION,
  CONVERSATION_ID,
  CONVERSATION_PATH,
  CONVERSATION_ROW,
  DEFAULT_LIST,
  HELD_LIST,
  HELD_MESSAGE_ID,
  message,
} from '@/test/synthetic-inbox';
import { LOOKUPS, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const MESSAGES = `GET ${CONVERSATION_PATH}/messages`;
const SEND_HELD = `POST /inbox/held-messages/${HELD_MESSAGE_ID}/send`;
const CANCEL_HELD = `POST /inbox/held-messages/${HELD_MESSAGE_ID}/cancel`;
const THREAD = `/inbox/${CONVERSATION_ID}`;

const HELD = message({
  id: HELD_MESSAGE_ID,
  direction: 'outbound',
  text: 'Synthetic reply queued before the suspension.',
  deliveryState: 'held',
  sentBy: { id: '00000000000000000000f701', name: 'Synthetic Counsellor' },
});

/** A held item names the contact exactly as the conversation does. */
function heldItem(contact: Partial<Pick<typeof CONVERSATION, 'link' | 'profileName'>> = {}) {
  return {
    conversationId: CONVERSATION_ID,
    contactPhone: CONVERSATION.contactPhone,
    profileName: CONVERSATION.profileName,
    link: CONVERSATION.link,
    ...contact,
    message: HELD,
  };
}

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [DEFAULT_LIST]: page([CONVERSATION_ROW]),
    [HELD_LIST]: page([heldItem()]),
    [`GET ${CONVERSATION_PATH}`]: ok(CONVERSATION),
    [MESSAGES]: page([HELD]),
    [`GET ${CONVERSATION_PATH}/notes`]: page([]),
    [`POST ${CONVERSATION_PATH}/read`]: ok({ conversationId: CONVERSATION_ID }),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

async function heldRow() {
  const list = await screen.findByRole('list', { name: 'Messages' }, FIRST_RENDER_WAIT);
  return within(list).getByText('Synthetic reply queued before the suspension.').closest('li');
}

describe('held messages in the inbox', () => {
  it('lists what is held above the conversations, with why and a way to the conversation', async () => {
    fakeApi(routes());
    renderApp('/inbox');
    const notice = await screen.findByRole('region', { name: 'Held messages' }, FIRST_RENDER_WAIT);
    expect(within(notice).getByText('1 held message')).toBeInTheDocument();
    expect(
      within(notice).getByText(
        'Queued before your account was suspended. Send or cancel each one.',
      ),
    ).toBeInTheDocument();
    expect(within(notice).getByRole('link', { name: 'Open conversation' })).toHaveAttribute(
      'href',
      expect.stringContaining(THREAD),
    );
  });

  it('names the contact as the inbox does: the linked student first', async () => {
    fakeApi(routes());
    renderApp('/inbox');
    const notice = await screen.findByRole('region', { name: 'Held messages' }, FIRST_RENDER_WAIT);
    expect(within(notice).getByText('Synthetic Student')).toBeInTheDocument();
    expect(within(notice).queryByText('Synthetic Contact')).not.toBeInTheDocument();
  });

  it.each([
    ['the WhatsApp name without a link', { link: null }, 'Synthetic Contact'],
    ['the number without a link or a name', { link: null, profileName: null }, '+0000000000001'],
  ])('falls back to %s', async (_case, contact, shown) => {
    fakeApi(routes({ [HELD_LIST]: page([heldItem(contact)]) }));
    renderApp('/inbox');
    const notice = await screen.findByRole('region', { name: 'Held messages' }, FIRST_RENDER_WAIT);
    expect(within(notice).getByText(shown)).toBeInTheDocument();
  });

  it('shows nothing when no message is held', async () => {
    fakeApi(routes({ [HELD_LIST]: page([]) }));
    renderApp('/inbox');
    await screen.findByRole('list', { name: 'Conversations' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('region', { name: 'Held messages' })).not.toBeInTheDocument();
  });

  it('says when held messages could not be checked, and tries again', async () => {
    const api = fakeApi(routes({ [HELD_LIST]: apiError('internal') }));
    renderApp('/inbox');
    expect(
      await screen.findByText('Could not check for held messages.', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.callsTo(HELD_LIST).length).toBeGreaterThan(1));
  });

  it('sends a held message after the person confirms', async () => {
    const api = fakeApi(
      routes({ [SEND_HELD]: ok({ messageId: HELD_MESSAGE_ID, deliveryState: 'queued' }) }),
    );
    renderApp(THREAD);
    const row = await heldRow();
    expect(within(row as HTMLElement).getByText('Held: not sent')).toBeInTheDocument();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Send' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Send this held message?' });
    expect(api.callsTo(SEND_HELD)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(api.callsTo(SEND_HELD)).toHaveLength(1));
    expect(await screen.findByText('Message queued to send')).toBeInTheDocument();
  });

  it('cancels a held message after the person confirms', async () => {
    const api = fakeApi(
      routes({ [CANCEL_HELD]: ok({ messageId: HELD_MESSAGE_ID, deliveryState: 'cancelled' }) }),
    );
    renderApp(THREAD);
    const row = await heldRow();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel this held message?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel message' }));
    await waitFor(() => expect(api.callsTo(CANCEL_HELD)).toHaveLength(1));
  });

  it.each([
    [
      'conflict',
      'This message cannot be sent now. Someone may already have sent or cancelled it, the number may be disconnected, or the template may no longer be approved. Check WhatsApp settings.',
    ],
    [
      'whatsapp_window_closed',
      'The 24-hour reply window has closed, so this text cannot be sent. Cancel it, and send an approved template instead.',
    ],
    [
      'whatsapp_opt_in_missing',
      'Outside the 24-hour window, a template needs the contact’s opt-in. Record it first, then send.',
    ],
    ['not_found', 'This message is no longer held, or is no longer in a conversation you can see.'],
  ] as const)('says why a send was refused with %s', async (code, sentence) => {
    fakeApi(routes({ [SEND_HELD]: apiError(code) }));
    renderApp(THREAD);
    const row = await heldRow();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Send' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Send this held message?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send message' }));
    expect(await within(dialog).findByText(sentence)).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('says when someone else already decided a held message', async () => {
    fakeApi(routes({ [CANCEL_HELD]: apiError('conflict') }));
    renderApp(THREAD);
    const row = await heldRow();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel this held message?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel message' }));
    expect(
      await within(dialog).findByText('Someone already sent or cancelled this message.'),
    ).toBeInTheDocument();
  });
});
