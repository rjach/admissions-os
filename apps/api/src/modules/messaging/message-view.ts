import { SEND_FAILURES, type InboxMessage } from '@aos/shared';
import { memberRef, type MemberNames } from '../members';

/** A message as the inbox shows it. Never Meta's ID, never the template's variables apart. */

export const MESSAGE_VIEW_FIELDS = {
  id: true,
  direction: true,
  type: true,
  text: true,
  templateName: true,
  templateLanguage: true,
  sentAt: true,
  deliveryState: true,
  deliveryErrorCode: true,
  sendFailureCode: true,
  sentByMemberId: true,
  mediaMimeType: true,
  mediaSizeBytes: true,
} as const;

export interface MessageViewRow {
  id: string;
  direction: InboxMessage['direction'];
  type: InboxMessage['type'];
  text: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  sentAt: Date;
  deliveryState: InboxMessage['deliveryState'];
  deliveryErrorCode: number | null;
  sendFailureCode: string | null;
  sentByMemberId: string | null;
  mediaMimeType: string | null;
  mediaSizeBytes: number | null;
}

type SendFailure = (typeof SEND_FAILURES)[number];
const KNOWN_FAILURES: ReadonlySet<string> = new Set(SEND_FAILURES);

function isSendFailure(code: string): code is SendFailure {
  return KNOWN_FAILURES.has(code);
}

function failureOf(row: MessageViewRow): InboxMessage['failure'] {
  if (row.deliveryState !== 'failed') return null;
  // Our own send failed, or Meta accepted it and later reported it undelivered.
  const code =
    row.sendFailureCode !== null && isSendFailure(row.sendFailureCode)
      ? row.sendFailureCode
      : 'delivery_failed';
  return { code, metaErrorCode: row.deliveryErrorCode };
}

const MEDIA_TYPES: ReadonlySet<string> = new Set(['document', 'image', 'audio']);

/**
 * @param row - Selected with MESSAGE_VIEW_FIELDS
 * @param members - Names of the colleagues who sent messages
 */
export function toInboxMessage(row: MessageViewRow, members: MemberNames): InboxMessage {
  return {
    id: row.id,
    direction: row.direction,
    type: row.type,
    text: row.text,
    template:
      row.templateName !== null
        ? { name: row.templateName, language: row.templateLanguage ?? '' }
        : null,
    sentAt: row.sentAt.toISOString(),
    deliveryState: row.deliveryState,
    failure: failureOf(row),
    sentBy: memberRef(members, row.sentByMemberId),
    media: MEDIA_TYPES.has(row.type)
      ? { mimeType: row.mediaMimeType, sizeBytes: row.mediaSizeBytes }
      : null,
  };
}
