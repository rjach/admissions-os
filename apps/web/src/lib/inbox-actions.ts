import {
  ConversationChangeResultSchema,
  type DocumentHandledBody,
  ConversationNoteSchema,
  HeldMessageChangeResultSchema,
  RequestSuggestionResultSchema,
  SendMessageResultSchema,
  type InboxSuggestionKind,
  type LinkConversationBody,
  type RecordOptInBody,
  type SendMessageBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes in the WhatsApp inbox. Each is audited by the API, and each send is
  pressed by a named person: nothing here sends on its own. POSTs that take no
  input send {} because the API refuses an empty JSON body.
*/

const NO_INPUT = {};

function conversationPath(conversationId: string, action: string): string {
  return `/inbox/conversations/${segment(conversationId)}/${action}`;
}

function change(conversationId: string, action: string, body: unknown = NO_INPUT) {
  return apiRequest(conversationPath(conversationId, action), ConversationChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** Marks the contact's messages as read for the whole team. */
export function markConversationRead(conversationId: string) {
  return change(conversationId, 'read');
}

/** Queues a text or template message. The send job sends it; the thread shows its state. */
export function sendConversationMessage(conversationId: string, body: SendMessageBody) {
  return apiRequest(conversationPath(conversationId, 'messages'), SendMessageResultSchema, {
    method: 'POST',
    body,
  });
}

/** Sends the student's portal sign-in link, so documents arrive through the upload check. */
export function sendUploadLink(conversationId: string) {
  return apiRequest(conversationPath(conversationId, 'upload-link'), SendMessageResultSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Clears the "a document arrived in chat" banner without sending the upload link. */
export function markDocumentHandled(conversationId: string, body: DocumentHandledBody) {
  return change(conversationId, 'document-handled', body);
}

/** Gives the conversation to a colleague, or to nobody. */
export function assignConversation(conversationId: string, memberId: string | null) {
  return change(conversationId, 'assign', { memberId });
}

export function addConversationNote(conversationId: string, text: string) {
  return apiRequest(conversationPath(conversationId, 'notes'), ConversationNoteSchema, {
    method: 'POST',
    body: { text },
  });
}

export function linkConversation(conversationId: string, body: LinkConversationBody) {
  return change(conversationId, 'link', body);
}

/** Records that the contact agreed to template messages, how and when. */
export function recordOptIn(conversationId: string, body: RecordOptInBody) {
  return change(conversationId, 'opt-in', body);
}

export function recordOptOut(conversationId: string) {
  return change(conversationId, 'opt-out');
}

export function closeConversation(conversationId: string) {
  return change(conversationId, 'close');
}

export function reopenConversation(conversationId: string) {
  return change(conversationId, 'reopen');
}

/** Asks AI for a reply draft or a summary. The answer arrives later; poll it. */
export function requestSuggestion(conversationId: string, kind: InboxSuggestionKind) {
  return apiRequest(
    conversationPath(conversationId, 'suggestions'),
    RequestSuggestionResultSchema,
    { method: 'POST', body: { kind } },
  );
}

function heldChange(messageId: string, action: 'send' | 'cancel') {
  return apiRequest(
    `/inbox/held-messages/${segment(messageId)}/${action}`,
    HeldMessageChangeResultSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** Sends a message held since before a suspension, under the same rules as a new send. */
export function sendHeldMessage(messageId: string) {
  return heldChange(messageId, 'send');
}

/** Cancels a message held since before a suspension. Final: it is never sent. */
export function cancelHeldMessage(messageId: string) {
  return heldChange(messageId, 'cancel');
}
