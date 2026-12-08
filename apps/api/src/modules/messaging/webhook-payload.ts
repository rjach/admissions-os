import type { DeliveryState } from '@aos/shared';
import { z } from 'zod';

/** The states Meta reports. `queued` is ours alone: it never comes from a webhook. */
const META_DELIVERY_STATES = [
  'sent',
  'delivered',
  'read',
  'failed',
] as const satisfies readonly DeliveryState[];

/**
 * Reading Meta's WhatsApp webhook body (Meta docs, read 9 December 2026), after
 * its signature has passed, into the minimal batch we store: per connected
 * phone number, the messages (ID, sender, type, text, media type) and the
 * delivery statuses. Everything else Meta sends is dropped. Each message or
 * status is read on its own, so one item we do not understand does not lose
 * the rest of the delivery; skipped items are counted, never logged.
 *
 * Message text and contact details are untrusted personal data: they are
 * stored and shown, never interpreted.
 */

/** WhatsApp's limit on a text message body. Longer text is cut, never refused. */
export const MAX_MESSAGE_TEXT_LENGTH = 4096;
const MAX_PROFILE_NAME_LENGTH = 256;
const MAX_MIME_TYPE_LENGTH = 200;
const MAX_META_MESSAGE_ID_LENGTH = 256;
/** More items than one delivery carries; a bound on what we store, not a rule from Meta. */
const MAX_ITEMS_PER_BATCH = 1000;
const MAX_ENTRIES = 100;
const MILLISECONDS_PER_SECOND = 1000;
const META_ID_PATTERN = /^\d{1,30}$/;
/** The contact's WhatsApp ID: country code and number, digits only. */
export const WA_ID_PATTERN = /^\d{5,20}$/;
const UNIX_SECONDS_PATTERN = /^\d{1,12}$/;
/** The webhook field that carries messages and statuses. Others (templates, account) are not built. */
const MESSAGES_FIELD = 'messages';

export const INBOUND_MESSAGE_TYPES = ['text', 'document', 'image', 'audio', 'other'] as const;
export type InboundMessageType = (typeof INBOUND_MESSAGE_TYPES)[number];

const MetaIdSchema = z.string().min(1).max(MAX_META_MESSAGE_ID_LENGTH);

/** One inbound message as stored in the sealed batch. */
export const InboundMessageSchema = z.strictObject({
  metaMessageId: MetaIdSchema,
  fromWaId: z.string().regex(WA_ID_PATTERN),
  profileName: z.string().max(MAX_PROFILE_NAME_LENGTH).nullable(),
  type: z.enum(INBOUND_MESSAGE_TYPES),
  text: z.string().max(MAX_MESSAGE_TEXT_LENGTH).nullable(),
  mediaMimeType: z.string().max(MAX_MIME_TYPE_LENGTH).nullable(),
  mediaSizeBytes: z.number().int().nonnegative().nullable(),
  sentAt: z.iso.datetime(),
});
export type InboundMessage = z.infer<typeof InboundMessageSchema>;

/** One delivery status of a message we sent, as stored in the sealed batch. */
export const InboundStatusSchema = z.strictObject({
  metaMessageId: MetaIdSchema,
  state: z.enum(META_DELIVERY_STATES),
  at: z.iso.datetime(),
  errorCode: z.number().int().nullable(),
});
export type InboundStatus = z.infer<typeof InboundStatusSchema>;

/** What one webhook event row holds, sealed, for one connected number. */
export const InboundBatchSchema = z.strictObject({
  messages: z.array(InboundMessageSchema).max(MAX_ITEMS_PER_BATCH),
  statuses: z.array(InboundStatusSchema).max(MAX_ITEMS_PER_BATCH),
});
export type InboundBatch = z.infer<typeof InboundBatchSchema>;

const EnvelopeSchema = z.object({
  object: z.literal('whatsapp_business_account'),
  entry: z
    .array(z.object({ changes: z.array(z.object({ field: z.string(), value: z.unknown() })) }))
    .max(MAX_ENTRIES),
});

const ValueSchema = z.object({
  metadata: z.object({ phone_number_id: z.string().regex(META_ID_PATTERN) }),
  contacts: z.array(z.unknown()).optional(),
  messages: z.array(z.unknown()).optional(),
  statuses: z.array(z.unknown()).optional(),
});

const MetaContactSchema = z.object({
  wa_id: z.string().regex(WA_ID_PATTERN),
  profile: z.object({ name: z.string() }).optional(),
});

// To confirm against the real app: whether media webhooks carry `file_size`. Read when present.
const MetaMediaSchema = z.object({
  mime_type: z.string().max(MAX_MIME_TYPE_LENGTH).optional(),
  file_size: z.number().int().nonnegative().optional(),
});

const MetaMessageSchema = z.object({
  id: MetaIdSchema,
  from: z.string().regex(WA_ID_PATTERN),
  timestamp: z.string().regex(UNIX_SECONDS_PATTERN),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  document: MetaMediaSchema.optional(),
  image: MetaMediaSchema.optional(),
  // Voice notes arrive as `audio` (with `voice: true`); both are stored as audio.
  audio: MetaMediaSchema.optional(),
});

const MetaStatusSchema = z.object({
  id: MetaIdSchema,
  status: z.enum(META_DELIVERY_STATES),
  timestamp: z.string().regex(UNIX_SECONDS_PATTERN),
  errors: z.array(z.object({ code: z.number().int() })).optional(),
});

/** What a delivery held, by Meta's phone number ID. */
export interface ParsedWebhook {
  batches: Map<string, InboundBatch>;
  /** Changes on other fields, and items we could not read. A count, never their content. */
  skipped: number;
}

function isoFromUnixSeconds(seconds: string): string {
  return new Date(Number(seconds) * MILLISECONDS_PER_SECOND).toISOString();
}

function profileNames(contacts: readonly unknown[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const candidate of contacts) {
    const contact = MetaContactSchema.safeParse(candidate);
    const name = contact.success ? contact.data.profile?.name.trim() : undefined;
    if (contact.success && name) {
      names.set(contact.data.wa_id, name.slice(0, MAX_PROFILE_NAME_LENGTH));
    }
  }
  return names;
}

function typeOf(metaType: string): InboundMessageType {
  if (
    metaType === 'text' ||
    metaType === 'document' ||
    metaType === 'image' ||
    metaType === 'audio'
  ) {
    return metaType;
  }
  return 'other';
}

function toInboundMessage(
  message: z.infer<typeof MetaMessageSchema>,
  names: Map<string, string>,
): InboundMessage {
  const type = typeOf(message.type);
  const media = type === 'document' || type === 'image' || type === 'audio' ? message[type] : null;
  return {
    metaMessageId: message.id,
    fromWaId: message.from,
    profileName: names.get(message.from) ?? null,
    type,
    text: type === 'text' ? (message.text?.body.slice(0, MAX_MESSAGE_TEXT_LENGTH) ?? null) : null,
    mediaMimeType: media?.mime_type ?? null,
    mediaSizeBytes: media?.file_size ?? null,
    sentAt: isoFromUnixSeconds(message.timestamp),
  };
}

function toInboundStatus(status: z.infer<typeof MetaStatusSchema>): InboundStatus {
  return {
    metaMessageId: status.id,
    state: status.status,
    at: isoFromUnixSeconds(status.timestamp),
    errorCode: status.errors?.[0]?.code ?? null,
  };
}

function batchFor(batches: Map<string, InboundBatch>, phoneNumberId: string): InboundBatch {
  const existing = batches.get(phoneNumberId);
  if (existing) return existing;
  const created: InboundBatch = { messages: [], statuses: [] };
  batches.set(phoneNumberId, created);
  return created;
}

/**
 * @param body - The JSON body, already parsed, after the signature check
 * @returns The batches by phone number ID, and how much was skipped
 */
export function parseMetaWebhook(body: unknown): ParsedWebhook {
  const envelope = EnvelopeSchema.safeParse(body);
  if (!envelope.success) return { batches: new Map(), skipped: 1 };
  const batches = new Map<string, InboundBatch>();
  let skipped = 0;
  for (const change of envelope.data.entry.flatMap((entry) => entry.changes)) {
    const value = change.field === MESSAGES_FIELD ? ValueSchema.safeParse(change.value) : null;
    if (!value?.success) {
      skipped += 1;
      continue;
    }
    const batch = batchFor(batches, value.data.metadata.phone_number_id);
    const names = profileNames(value.data.contacts ?? []);
    for (const candidate of value.data.messages ?? []) {
      const message = MetaMessageSchema.safeParse(candidate);
      if (message.success && batch.messages.length < MAX_ITEMS_PER_BATCH) {
        batch.messages.push(toInboundMessage(message.data, names));
      } else skipped += 1;
    }
    for (const candidate of value.data.statuses ?? []) {
      const status = MetaStatusSchema.safeParse(candidate);
      if (status.success && batch.statuses.length < MAX_ITEMS_PER_BATCH) {
        batch.statuses.push(toInboundStatus(status.data));
      } else skipped += 1;
    }
  }
  for (const [phoneNumberId, batch] of batches) {
    if (batch.messages.length === 0 && batch.statuses.length === 0) batches.delete(phoneNumberId);
  }
  return { batches, skipped };
}
