import type {
  Conversation,
  ConversationListItem,
  InboxMessage,
  InboxSuggestion,
  WhatsAppNumber,
  WhatsAppSettings,
} from '@aos/shared';
import { BRANCH_ID, COUNSELLOR_ID, STUDENT_ID } from './synthetic-records';

/*
  Synthetic WhatsApp inbox records for screen tests. Invented names, numbers
  in an obviously invalid range, IDs in the API's 24-hex form.
*/

export const CONVERSATION_ID = '00000000000000000000f001';
export const CHANNEL_ID = '00000000000000000000f101';
export const TEMPLATE_ID = '00000000000000000000f201';
export const SUGGESTION_ID = '00000000000000000000f301';
export const ATTEMPT_ID = '00000000000000000000f401';

export const CONVERSATIONS_PATH = '/inbox/conversations';
export const CONVERSATION_PATH = `${CONVERSATIONS_PATH}/${CONVERSATION_ID}`;
export const DEFAULT_LIST = `GET ${CONVERSATIONS_PATH}?view=all&status=open`;
export const HELD_LIST = 'GET /inbox/held-messages';
export const HELD_MESSAGE_ID = '00000000000000000000f601';

export const CONVERSATION_ROW: ConversationListItem = {
  id: CONVERSATION_ID,
  status: 'open',
  contactPhone: '+0000000000001',
  profileName: 'Synthetic Contact',
  link: null,
  assignedTo: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  unreadCount: 0,
  lastMessageAt: '2026-12-09T08:00:00.000Z',
  documentReceived: false,
  lastInboundType: 'text',
  awaitingReply: true,
  window: { open: true, closesAt: '2026-12-10T08:00:00.000Z' },
};

/** A conversation linked to a student, inside the window, where everything is allowed. */
export const CONVERSATION: Conversation = {
  ...CONVERSATION_ROW,
  link: { kind: 'student', id: STUDENT_ID, name: 'Synthetic Student' },
  channel: { id: CHANNEL_ID, displayNumber: '+0000000000999', status: 'connected' },
  lastInboundAt: '2026-12-09T08:00:00.000Z',
  optIn: null,
  optInHistory: [],
  textAllowed: true,
  templatesAllowed: true,
  uploadLink: { available: true, blockedBy: null },
  assistance: { available: true, blockedBy: null },
  createdAt: '2026-12-08T08:00:00.000Z',
};

/** Outside the window with no opt-in: nothing may be sent until an opt-in is recorded. */
export const CLOSED_WINDOW: Conversation = {
  ...CONVERSATION,
  window: { open: false, closesAt: '2026-12-08T08:00:00.000Z' },
  textAllowed: false,
  templatesAllowed: false,
  uploadLink: { available: false, blockedBy: 'window_closed' },
};

export function message(overrides: Partial<InboxMessage> = {}): InboxMessage {
  return {
    id: '00000000000000000000f501',
    direction: 'inbound',
    type: 'text',
    text: 'Synthetic question: which intakes are open?',
    template: null,
    sentAt: '2026-12-09T08:00:00.000Z',
    deliveryState: null,
    failure: null,
    sentBy: null,
    media: null,
    ...overrides,
  };
}

export const APPROVED_TEMPLATE = {
  id: TEMPLATE_ID,
  name: 'synthetic_follow_up',
  language: 'en',
  category: 'utility',
  status: 'approved',
  bodyText: 'Hello {{1}}, your appointment is on {{2}}.',
  parameterCount: 2,
  wordingWarning: [],
  syncedAt: '2026-12-08T08:00:00.000Z',
} as const;

export function suggestion(overrides: Partial<InboxSuggestion> = {}): InboxSuggestion {
  return {
    id: SUGGESTION_ID,
    kind: 'reply',
    status: 'ready',
    outcome: 'reply',
    text: 'Synthetic draft: the July intake is open for applications.',
    declineReason: null,
    instructionsFound: false,
    failure: null,
    packs: [],
    aiProduced: true,
    createdAt: '2026-12-09T08:01:00.000Z',
    ...overrides,
  };
}

export const NUMBER: WhatsAppNumber = {
  id: CHANNEL_ID,
  displayNumber: '+0000000000999',
  verifiedName: 'Synthetic Consultancy',
  branchId: BRANCH_ID,
  status: 'connected',
  connectedAt: '2026-12-08T08:00:00.000Z',
  connectedBy: { id: COUNSELLOR_ID, name: 'Synthetic Owner' },
  disconnectedAt: null,
};

export const SETTINGS: WhatsAppSettings = {
  available: true,
  numbers: [NUMBER],
  latestAttempt: null,
};

export const SYNC_DONE = {
  channelAccountId: CHANNEL_ID,
  status: 'succeeded',
  failure: null,
  templateCount: 3,
  lastSyncedAt: '2026-12-08T09:00:00.000Z',
} as const;
