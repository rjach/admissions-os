import type { ErrorCode } from '@aos/shared';
import { ApiError } from './api-client';
import { failureSentence } from './restricted-errors';

/*
  What a refused inbox or WhatsApp change means, in words. Screens switch on
  the error code, never on the server's message text.
*/

type Sentences = Partial<Record<ErrorCode, string>>;

function sentenceFor(error: unknown, sentences: Sentences, fallback: string): string {
  return (
    (error instanceof ApiError ? sentences[error.code] : undefined) ??
    failureSentence(error, fallback)
  );
}

const SEND_FAILURES: Sentences = {
  whatsapp_window_closed:
    'The 24-hour reply window has closed. Only an approved template can be sent now.',
  whatsapp_opt_in_missing:
    'Outside the 24-hour window, a template needs the contact’s opt-in. Record it first.',
  conflict:
    'This can no longer be sent: the number may be disconnected or the template no longer approved. Check WhatsApp settings.',
  invalid_input:
    'Check the message. Fill in every template value, and keep the text within WhatsApp’s length limit.',
  not_found: 'This conversation is no longer available to you.',
};

const HELD_SEND_FAILURES: Sentences = {
  conflict:
    'This message cannot be sent now. Someone may already have sent or cancelled it, the number may be disconnected, or the template may no longer be approved. Check WhatsApp settings.',
  whatsapp_window_closed:
    'The 24-hour reply window has closed, so this text cannot be sent. Cancel it, and send an approved template instead.',
  whatsapp_opt_in_missing:
    'Outside the 24-hour window, a template needs the contact’s opt-in. Record it first, then send.',
  not_found: 'This message is no longer held, or is no longer in a conversation you can see.',
};

const HELD_CANCEL_FAILURES: Sentences = {
  conflict: 'Someone already sent or cancelled this message.',
  not_found: 'This message is no longer held, or is no longer in a conversation you can see.',
};

const UPLOAD_LINK_FAILURES: Sentences = {
  whatsapp_not_linked_to_student: 'Link this conversation to a student first.',
  portal_account_missing:
    'This student has no portal account yet. Invite them from the Portal tab on their record.',
  unavailable: 'The student portal is not set up on this server, so there is no link to send.',
  whatsapp_window_closed:
    'The 24-hour reply window has closed. The link can be sent when the contact writes again.',
  conflict:
    'Your WhatsApp number is disconnected. The owner can connect it again in WhatsApp settings.',
};

const ASSIGN_FAILURES: Sentences = {
  forbidden:
    'You can take an unassigned conversation for yourself only. A manager can assign it to anyone.',
  conflict: 'Someone else took this conversation at the same moment.',
  invalid_input: 'This person’s role does not work the inbox. Choose someone else.',
  not_found: 'This person is no longer active. Choose someone else.',
};

const SUGGESTION_REQUEST_FAILURES: Sentences = {
  whatsapp_not_linked_to_student: 'Suggestions are only for conversations linked to a student.',
  ai_consent_missing:
    'The student has not agreed to AI reading of their messages under the current notice. Consent is recorded on the Portal tab of their record.',
  ai_unavailable: 'AI suggestions are not available right now. Reply yourself.',
};

const CONNECT_COMPLETE_FAILURES: Sentences = {
  not_found:
    'This connection request was started by someone else, or in another browser session. Start again from WhatsApp settings.',
  conflict:
    'This connection request has expired or was already used. Start again from WhatsApp settings.',
  unavailable: 'WhatsApp is not set up on this server yet.',
};

/**
 * @param error - What a send of a text or a template failed with
 * @returns The sentence to show under the reply box
 */
export function sendFailureText(error: unknown): string {
  return sentenceFor(error, SEND_FAILURES, 'Could not send the message. Try again.');
}

/** @returns The sentence to show when a held message could not be sent */
export function heldSendFailureText(error: unknown): string {
  return sentenceFor(error, HELD_SEND_FAILURES, 'Could not send the message. Try again.');
}

/** @returns The sentence to show when a held message could not be cancelled */
export function heldCancelFailureText(error: unknown): string {
  return sentenceFor(error, HELD_CANCEL_FAILURES, 'Could not cancel the message. Try again.');
}

/** @returns The sentence to show when the upload link could not be sent */
export function uploadLinkFailureText(error: unknown): string {
  return sentenceFor(error, UPLOAD_LINK_FAILURES, 'Could not send the upload link. Try again.');
}

/** @returns The sentence to show when a conversation could not be assigned */
export function assignFailureText(error: unknown): string {
  return sentenceFor(error, ASSIGN_FAILURES, 'Could not assign the conversation. Try again.');
}

/** @returns The sentence to show when asking for an AI suggestion was refused */
export function suggestionRequestFailureText(error: unknown): string {
  return sentenceFor(
    error,
    SUGGESTION_REQUEST_FAILURES,
    'Could not ask for a suggestion. Try again, or reply yourself.',
  );
}

/** @returns The sentence to show when the callback page could not hand Meta's code to the API */
export function connectCompleteFailureText(error: unknown): string {
  return sentenceFor(
    error,
    CONNECT_COMPLETE_FAILURES,
    'Could not finish the connection. Start again from WhatsApp settings.',
  );
}
