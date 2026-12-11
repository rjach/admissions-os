import type {
  ConversationListItem,
  DeliveryState,
  DOCUMENT_HANDLED_REASONS,
  INBOX_SUGGESTION_DECLINE_REASONS,
  INBOX_SUGGESTION_FAILURES,
  InboxAssistanceBlock,
  InboxSuggestion,
  MESSAGE_TEMPLATE_CATEGORIES,
  MESSAGE_TEMPLATE_STATUSES,
  MessageType,
  OptInSource,
  SEND_FAILURES,
  UploadLinkBlock,
  WordingCategory,
} from '@aos/shared';
import { formatIsoDate } from '@aos/ui';
import { formatDate, formatTime, localDayOf } from './format';

/**
 * How the WhatsApp inbox names codes from the API (Release 1, area 9). Whole
 * sentences, so each can be translated as one (claims-and-wording.md).
 */

type SendFailure = (typeof SEND_FAILURES)[number];
type SuggestionFailure = (typeof INBOX_SUGGESTION_FAILURES)[number];
type DeclineReason = (typeof INBOX_SUGGESTION_DECLINE_REASONS)[number];

/** Said beside every outbound message. A word, never only a colour or an icon. */
export const DELIVERY_STATE_LABELS: Record<DeliveryState, string> = {
  queued: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Not delivered',
  held: 'Held: not sent',
  cancelled: 'Cancelled',
};

export const SEND_FAILURE_TEXT: Record<SendFailure, string> = {
  meta_refused: 'WhatsApp refused this message. It was not sent.',
  meta_unreachable: 'WhatsApp could not be reached, so this message was not sent.',
  meta_invalid_response:
    'WhatsApp answered in a way we could not read. Before you send it again, open this chat on the office WhatsApp phone and look for the message there.',
  number_disconnected: 'Your number was disconnected before this message was sent.',
  send_interrupted:
    'Sending was cut off. The message may or may not have reached the contact, so it was not sent again. Before you send it again, open this chat on the office WhatsApp phone and look for the message there.',
  delivery_failed: 'WhatsApp accepted this message but could not deliver it to the contact.',
};

/** Why the upload link button cannot send now. */
export const UPLOAD_LINK_BLOCK_TEXT: Record<UploadLinkBlock, string> = {
  not_linked_to_student:
    'The upload link goes to a student’s portal. Link this conversation to a student first.',
  portal_account_missing:
    'This student has no portal account yet. Invite them from the Portal tab on their record, then send the link.',
  portal_off: 'The student portal is not set up on this server, so there is no link to send.',
  window_closed:
    'The upload link can only be sent while the 24-hour reply window is open. It opens again when the contact writes.',
  number_disconnected:
    'Your WhatsApp number is disconnected. The owner can connect it again in WhatsApp settings.',
};

/** Why AI suggestions are not offered for this conversation. */
export const ASSISTANCE_BLOCK_TEXT: Record<InboxAssistanceBlock, string> = {
  not_linked_to_student: 'Suggestions are only for conversations linked to a student.',
  turned_off: 'AI suggestions are turned off for your organisation.',
  not_set_up: 'AI is not set up on this server.',
  switched_off: 'AI suggestions are switched off on this server for now.',
  consent_missing:
    'The student has not agreed to AI reading of their messages under the current notice. Consent is recorded on the Portal tab of their record.',
  budget_used: 'Your organisation has used this month’s AI allowance.',
};

export const SUGGESTION_FAILURE_TEXT: Record<SuggestionFailure, string> = {
  turned_off: ASSISTANCE_BLOCK_TEXT.turned_off,
  not_set_up: ASSISTANCE_BLOCK_TEXT.not_set_up,
  consent_missing: ASSISTANCE_BLOCK_TEXT.consent_missing,
  budget_used: ASSISTANCE_BLOCK_TEXT.budget_used,
  ai_did_not_answer: 'The AI service did not answer in time. Try again, or reply yourself.',
  answer_not_usable: 'The AI answer could not be used, so it was not shown. Reply yourself.',
  not_linked_to_student: 'The conversation is no longer linked to a student.',
  nothing_to_read: 'There are no messages to read yet.',
  interrupted: 'The suggestion was interrupted. Try again.',
};

/** Why the assistant gave no draft. Says what to do instead. */
export const DECLINE_REASON_TEXT: Record<DeclineReason, string> = {
  statement_writing:
    'The contact asked for a statement, SOP or letter to be written. We do not write these; the student writes their own.',
  visa_strategy:
    'The contact asked what to say or submit to get a visa. Refer them to your documentation officer or a registered migration agent.',
  document_editing:
    'The contact asked for a document to be made or changed. We do not create or edit evidence documents.',
  authenticity_verdict:
    'The contact asked whether a document is genuine. We do not judge that. Your documentation officer reviews documents.',
  out_of_scope: 'The question is outside what the assistant answers. Reply yourself.',
  document_content:
    'These messages are document content. Documents are checked through the upload link, not summarised from chat.',
};

export const OPT_IN_SOURCE_LABELS: Record<OptInSource, string> = {
  in_person: 'In person',
  phone_call: 'Phone call',
  paper_form: 'Paper form',
  website_form: 'Website form',
  whatsapp_message: 'WhatsApp message',
  other: 'Other',
};

/** A connect attempt that failed, by the code the job recorded. */
export const CONNECT_FAILURE_TEXT: Record<string, string> = {
  meta_refused:
    'Meta refused the connection. Check that you chose the account that owns your WhatsApp Business number, then try again.',
  meta_unreachable: 'Meta could not be reached. Try again in a few minutes.',
  meta_invalid_response: 'Meta answered in a way we could not read. Try again later.',
  no_numbers:
    'Meta showed no WhatsApp number for the account you chose. Choose a WhatsApp Business account with a number, then try again.',
};
export const CONNECT_FAILURE_FALLBACK = 'The connection did not finish. Try again.';

/** A template sync that failed, by the code the job recorded. */
export const TEMPLATE_SYNC_FAILURE_TEXT: Record<string, string> = {
  meta_refused: 'Meta refused the request for templates. Try connecting the number again.',
  meta_unreachable: 'Meta could not be reached. Try again in a few minutes.',
  meta_invalid_response: 'Meta answered in a way we could not read. Try again later.',
  number_disconnected: 'The number is disconnected. Connect it again first.',
};
export const TEMPLATE_SYNC_FAILURE_FALLBACK = 'The last sync did not finish. Try again.';

/** A file's size as people read it, such as "240 KB". */
export function formatFileSize(bytes: number): string {
  const KILOBYTE = 1024;
  const MEGABYTE = KILOBYTE * KILOBYTE;
  if (bytes >= MEGABYTE) return `${(bytes / MEGABYTE).toFixed(1)} MB`;
  return `${String(Math.max(1, Math.round(bytes / KILOBYTE)))} KB`;
}

type DocumentHandledReason = (typeof DOCUMENT_HANDLED_REASONS)[number];

/** Why staff cleared the "a document arrived in chat" banner. */
export const DOCUMENT_HANDLED_REASON_LABELS: Record<DocumentHandledReason, string> = {
  not_evidence: 'It is not an evidence document',
  already_uploaded: 'They already uploaded it in the portal',
  other: 'Another reason',
};

/** Kinds of wording a template was flagged for, in plain words. */
export const WORDING_CATEGORY_TEXT: Record<WordingCategory, string> = {
  promised_outcome: 'A promised visa or admission outcome',
  outcome_prediction: 'A prediction about a visa or admission outcome',
  migration_promise: 'A promise about migration or permanent residence',
  inducement: 'An inducement, such as a gift or cashback',
  accusation: 'An accusation against a person',
  authenticity_verdict: 'A verdict on whether a document is genuine',
};

type TemplateCategory = (typeof MESSAGE_TEMPLATE_CATEGORIES)[number];
type TemplateStatus = (typeof MESSAGE_TEMPLATE_STATUSES)[number];

/** Meta's template categories, in plain words. */
export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  marketing: 'Marketing',
  utility: 'Utility',
  authentication: 'Authentication',
  other: 'Other category',
};

/** Where Meta's review of a template stands. Only approved ones can be sent. */
export const TEMPLATE_STATUS_LABELS: Record<TemplateStatus, string> = {
  approved: 'Approved',
  pending: 'Waiting for Meta’s review',
  rejected: 'Rejected by Meta',
  paused: 'Paused by Meta',
  disabled: 'Disabled by Meta',
  other: 'Status unknown',
};

/** The contact's newest message, when it is something the row should name. */
export const LAST_INBOUND_TEXT: Partial<Record<MessageType, string>> = {
  audio: 'Sent a voice message',
  document: 'Sent a document',
  image: 'Sent a photo',
  other: 'Sent a message the inbox cannot show',
};

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', ne: 'Nepali' };

/**
 * @param code - Meta's template language, such as `en_US` or `ne`
 * @returns "English" or "Nepali", otherwise the code as Meta gave it
 */
export function templateLanguageName(code: string): string {
  const base = code.split('_')[0] ?? code;
  return LANGUAGE_NAMES[base] ?? code;
}

const BLANK_LABELS = [
  'First blank',
  'Second blank',
  'Third blank',
  'Fourth blank',
  'Fifth blank',
  'Sixth blank',
  'Seventh blank',
  'Eighth blank',
  'Ninth blank',
  'Tenth blank',
];

/** @returns "First blank" for index 0, and so on */
export function blankLabel(index: number): string {
  return BLANK_LABELS[index] ?? `Blank ${String(index + 1)}`;
}

type SuggestionPack = InboxSuggestion['packs'][number];

/**
 * @param pack - A pack a reply draft was grounded in
 * @param today - `YYYY-MM-DD`, passed in so tests can fix it
 * @returns Whether the pack is reviewed and not past its review date
 */
export function packIsCurrent(pack: SuggestionPack, today: string): boolean {
  if (pack.reviewStatus !== 'released') return false;
  return pack.nextReviewOn === null || pack.nextReviewOn >= today;
}

/**
 * The pack a draft used, its version and review state, as one sentence.
 *
 * @param pack - A pack a reply draft was grounded in
 * @param today - `YYYY-MM-DD`, passed in so tests can fix it
 */
export function packLine(pack: SuggestionPack, today: string): string {
  const name = `${pack.id} ${pack.version}`;
  if (pack.reviewStatus === 'draft') return `Requirements from pack ${name}, not reviewed`;
  if (pack.nextReviewOn === null) return `Requirements from pack ${name}, reviewed`;
  const due = formatIsoDate(pack.nextReviewOn);
  return pack.nextReviewOn >= today
    ? `Requirements from pack ${name}, reviewed, next review due ${due}`
    : `Requirements from pack ${name}, review overdue since ${due}`;
}

/**
 * When free replies end, for a row of the list: the time when it is today,
 * otherwise the date and time.
 *
 * @param conversation - The row
 * @param now - The current time, passed in so tests can fix it
 */
export function replyWindowRowText(conversation: ConversationListItem, now: Date): string {
  const { open, closesAt } = conversation.window;
  if (!open || closesAt === null) return 'Reply window closed';
  const time = formatTime(closesAt);
  return localDayOf(closesAt) === localDayOf(now.toISOString())
    ? `Replies until ${time}`
    : `Replies until ${formatDate(closesAt)}, ${time}`;
}
