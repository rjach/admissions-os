import { randomBytes } from 'node:crypto';
import {
  createFakeWhatsAppGateway,
  deriveWhatsAppTokenKey,
  type FakeWhatsAppGateway,
  type WhatsAppSetup,
} from '../modules/messaging';

/**
 * Synthetic Meta webhook bodies for tests. Every number is invented: the
 * WhatsApp IDs start 000, which no country code uses. Never use a real
 * person's number or message here.
 */

/** A connected number's Meta ID, for tests that need one. */
export const SYNTHETIC_NUMBER_ID = '100000000000001';
/** A sender's WhatsApp ID. Starts 000: no country has that code. */
export const SYNTHETIC_WA_ID = '0009800000001';
const SYNTHETIC_TIMESTAMP = String(Date.UTC(2026, 11, 9) / 1000);

interface SyntheticMessage {
  id: string;
  type: string;
  text?: string;
  mimeType?: string;
  from?: string;
}

interface SyntheticStatus {
  id: string;
  status: string;
  errorCode?: number;
}

function metaMessage(
  message: SyntheticMessage,
  from: string,
  timestamp: string,
): Record<string, unknown> {
  const base = { id: message.id, from: message.from ?? from, timestamp };
  if (message.type === 'text') {
    return { ...base, type: 'text', text: { body: message.text ?? '' } };
  }
  if (message.type === 'document' || message.type === 'image' || message.type === 'audio') {
    return {
      ...base,
      type: message.type,
      [message.type]: { id: 'media.synthetic', mime_type: message.mimeType ?? 'application/pdf' },
    };
  }
  return { ...base, type: message.type };
}

/**
 * One delivery for one number, shaped as Meta documents it (read 9 December 2026).
 *
 * @param options - The number, sender, profile name, messages, statuses, and
 *   when the messages were sent (default 9 December 2026, 00:00 UTC)
 */
export function syntheticDelivery(options: {
  phoneNumberId?: string;
  waId?: string;
  profileName?: string;
  messages?: SyntheticMessage[];
  statuses?: SyntheticStatus[];
  sentAt?: Date;
}) {
  const waId = options.waId ?? SYNTHETIC_WA_ID;
  const timestamp = options.sentAt
    ? String(Math.floor(options.sentAt.getTime() / 1000))
    : SYNTHETIC_TIMESTAMP;
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '200000000000002',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '0000000000',
                phone_number_id: options.phoneNumberId ?? SYNTHETIC_NUMBER_ID,
              },
              contacts: [
                { profile: { name: options.profileName ?? 'Synthetic Student Zero' }, wa_id: waId },
              ],
              ...(options.messages
                ? {
                    messages: options.messages.map((message) =>
                      metaMessage(message, waId, timestamp),
                    ),
                  }
                : {}),
              ...(options.statuses
                ? {
                    statuses: options.statuses.map((status) => ({
                      id: status.id,
                      status: status.status,
                      timestamp: SYNTHETIC_TIMESTAMP,
                      recipient_id: waId,
                      ...(status.errorCode === undefined
                        ? {}
                        : { errors: [{ code: status.errorCode, title: 'Synthetic' }] }),
                    })),
                  }
                : {}),
            },
          },
        ],
      },
    ],
  };
}

/** The fake's app secret in tests. Synthetic. */
export const SYNTHETIC_APP_SECRET = 'synthetic-app-secret-0000';
export const SYNTHETIC_VERIFY_TOKEN = 'synthetic-verify-token-0000';

/** WhatsApp on, with the in-memory fake gateway, for route and integration tests. */
export function fakeWhatsAppSetup(): Exclude<WhatsAppSetup, { mode: 'off' }> & {
  mode: 'fake';
  gateway: FakeWhatsAppGateway;
} {
  return {
    mode: 'fake',
    gateway: createFakeWhatsAppGateway(),
    appSecret: SYNTHETIC_APP_SECRET,
    verifyToken: SYNTHETIC_VERIFY_TOKEN,
    tokenKey: deriveWhatsAppTokenKey(randomBytes(32)),
    callbackOrigin: 'http://localhost:4000',
    redirectUri: 'http://localhost:5173/settings/whatsapp/callback',
  };
}

/** A sender unique to this run, so leads from earlier runs never match. Starts 000. */
export function syntheticWaId(): string {
  const digits = randomBytes(5).readUIntBE(0, 5).toString().padStart(10, '0').slice(-10);
  return `000${digits}`;
}
