import { hkdfSync } from 'node:crypto';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';

/**
 * Sealing each consultancy's WhatsApp access token (docs/08-security-soc2.md,
 * "Tokens for WhatsApp and other integrations are encrypted with a separate
 * key"). The key is derived by HKDF from WHATSAPP_TOKEN_KEY, never from
 * AUTH_ENCRYPTION_KEY, under its own label; sealing is the field encryption's
 * AES-256-GCM, bound to the organisation, `ChannelAccount` and `accessToken`,
 * so a sealed token copied to another organisation does not open.
 */

const HASH = 'sha256';
const KEY_BYTES = 32;
const TOKEN_KEY_LABEL = 'aos/whatsapp-token/v1';
// Fixed and public by design: the input key is already uniformly random.
const TOKEN_KEY_SALT = Buffer.alloc(0);
const MODEL = 'ChannelAccount';
const FIELD = 'accessToken';

/** The key that seals access tokens. A distinct type, so the field key cannot be passed by mistake. */
export interface WhatsAppTokenKey {
  readonly sealing: FieldKey;
}

/**
 * @param whatsAppTokenKey - The 32-byte WHATSAPP_TOKEN_KEY
 * @returns The token sealing key
 */
export function deriveWhatsAppTokenKey(whatsAppTokenKey: Buffer): WhatsAppTokenKey {
  const derived = hkdfSync(HASH, whatsAppTokenKey, TOKEN_KEY_SALT, TOKEN_KEY_LABEL, KEY_BYTES);
  return { sealing: { fieldKey: Buffer.from(derived) } };
}

/**
 * @param key - The token key
 * @param accessToken - The token in clear, straight from the code exchange
 * @param orgId - The organisation it belongs to
 * @returns The sealed token, safe to store
 */
export function sealAccessToken(key: WhatsAppTokenKey, accessToken: string, orgId: string): string {
  return sealField(key.sealing, accessToken, { orgId, model: MODEL, field: FIELD });
}

/**
 * Opens a sealed token just before a call to Meta. Never log or return the result.
 *
 * @throws Error when altered, or sealed for another organisation or with another key
 */
export function openAccessToken(key: WhatsAppTokenKey, sealed: string, orgId: string): string {
  return openField(key.sealing, sealed, { orgId, model: MODEL, field: FIELD });
}

const CONNECT_MODEL = 'WhatsAppConnectAttempt';
const CODE_FIELD = 'code';

/**
 * Seals Meta's OAuth code between the complete route and the connect job.
 *
 * @returns The sealed code, safe to store until the job has exchanged it
 */
export function sealConnectCode(key: WhatsAppTokenKey, code: string, orgId: string): string {
  return sealField(key.sealing, code, { orgId, model: CONNECT_MODEL, field: CODE_FIELD });
}

/**
 * @throws Error when altered, or sealed for another organisation or with another key
 */
export function openConnectCode(key: WhatsAppTokenKey, sealed: string, orgId: string): string {
  return openField(key.sealing, sealed, { orgId, model: CONNECT_MODEL, field: CODE_FIELD });
}
