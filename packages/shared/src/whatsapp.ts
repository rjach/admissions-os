import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { MemberRefSchema } from './records';

/** WhatsApp inbox and settings (`/inbox`, `/settings/whatsapp`; Release 1, area 9). */

export const CHANNEL_ACCOUNT_STATUSES = ['connected', 'disconnected'] as const;
export type ChannelAccountStatus = (typeof CHANNEL_ACCOUNT_STATUSES)[number];

/** One press of Connect: state issued, code received and being exchanged, then the outcome. */
export const WHATSAPP_CONNECT_STATUSES = ['started', 'queued', 'connected', 'failed'] as const;
export type WhatsAppConnectStatus = (typeof WHATSAPP_CONNECT_STATUSES)[number];

export const CONVERSATION_STATUSES = ['open', 'closed'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

/** How a contact agreed to template messages, as staff record it. */
export const OPT_IN_SOURCES = [
  'in_person',
  'phone_call',
  'paper_form',
  'website_form',
  'whatsapp_message',
  'other',
] as const;
export type OptInSource = (typeof OPT_IN_SOURCES)[number];

export const MESSAGE_DIRECTIONS = ['inbound', 'outbound'] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

/** `audio` includes voice notes: the screen says one arrived. The file is not downloaded. */
export const MESSAGE_TYPES = ['text', 'template', 'document', 'image', 'audio', 'other'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

/**
 * Outbound only. `queued`: saved when a person pressed send, waiting for the send job.
 * Moves forward: queued, sent, delivered, read; failed from queued, sent or delivered.
 * `held`: queued before the organisation was suspended and not sent; after a restore a
 * person sends it (back to `queued`) or cancels it (`cancelled`, final). Founder, 10
 * December 2026.
 */
export const DELIVERY_STATES = [
  'queued',
  'sent',
  'delivered',
  'read',
  'failed',
  'held',
  'cancelled',
] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

/**
 * Why a connect attempt failed. Plain codes the settings screen turns into words.
 * `meta_refused`: Meta refused the code or a call; `meta_unreachable`: Meta did not answer, after retries;
 * `meta_invalid_response`: Meta answered something we do not understand;
 * `no_numbers`: the token can see no WhatsApp number.
 */
export const WHATSAPP_CONNECT_FAILURES = [
  'meta_refused',
  'meta_unreachable',
  'meta_invalid_response',
  'no_numbers',
] as const;

const MAX_CODE_LENGTH = 2048;
const MAX_STATE_LENGTH = 256;

export const WhatsAppNumberSchema = z.object({
  id: z.string(),
  /** The consultancy's own number, as Meta formats it. */
  displayNumber: z.string(),
  verifiedName: z.nullable(z.string()),
  /** New enquiries on this number become leads in this office. */
  branchId: z.string(),
  status: z.enum(CHANNEL_ACCOUNT_STATUSES),
  connectedAt: z.string(),
  connectedBy: z.nullable(MemberRefSchema),
  disconnectedAt: z.nullable(z.string()),
});

export type WhatsAppNumber = z.infer<typeof WhatsAppNumberSchema>;

export const WhatsAppConnectAttemptSchema = z.object({
  id: z.string(),
  status: z.enum(WHATSAPP_CONNECT_STATUSES),
  /** One of WHATSAPP_CONNECT_FAILURES when failed; null otherwise. */
  errorCode: z.nullable(z.string()),
  connectedCount: z.number(),
  createdAt: z.string(),
});

export type WhatsAppConnectAttempt = z.infer<typeof WhatsAppConnectAttemptSchema>;

/** `GET /settings/whatsapp`. Never a token. */
export const WhatsAppSettingsSchema = z.object({
  /** False when WhatsApp is not set up on this server: Connect answers `unavailable`. */
  available: z.boolean(),
  numbers: z.array(WhatsAppNumberSchema),
  latestAttempt: z.nullable(WhatsAppConnectAttemptSchema),
});

export type WhatsAppSettings = z.infer<typeof WhatsAppSettingsSchema>;

/** `POST /settings/whatsapp/connect`. */
export const StartWhatsAppConnectBodySchema = z.strictObject({
  /** The office whose enquiries arrive on the number. */
  branchId: ObjectIdSchema,
});

export type StartWhatsAppConnectBody = z.infer<typeof StartWhatsAppConnectBodySchema>;

export const StartWhatsAppConnectResultSchema = z.object({
  attemptId: z.string(),
  /** Open in a popup. Meta sends it back to `/settings/whatsapp/callback?code&state`. */
  dialogUrl: z.string(),
  expiresAt: z.string(),
});

/** `POST /settings/whatsapp/connect/complete`, with what the callback page received. */
export const CompleteWhatsAppConnectBodySchema = z.strictObject({
  code: z.string().check(z.minLength(1), z.maxLength(MAX_CODE_LENGTH)),
  state: z.string().check(z.minLength(1), z.maxLength(MAX_STATE_LENGTH)),
});

export type CompleteWhatsAppConnectBody = z.infer<typeof CompleteWhatsAppConnectBodySchema>;

/** The attempt is now `queued`; poll `GET /settings/whatsapp` for the outcome. */
export const CompleteWhatsAppConnectResultSchema = z.object({
  attemptId: z.string(),
  status: z.enum(WHATSAPP_CONNECT_STATUSES),
});

/** `POST /settings/whatsapp/disconnect`. */
export const DisconnectWhatsAppBodySchema = z.strictObject({
  channelAccountId: ObjectIdSchema,
});

export type DisconnectWhatsAppBody = z.infer<typeof DisconnectWhatsAppBodySchema>;

export const DisconnectWhatsAppResultSchema = z.object({ channelAccountId: z.string() });
