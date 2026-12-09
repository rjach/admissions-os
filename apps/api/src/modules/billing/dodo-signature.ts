import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Dodo signs webhooks by the Standard Webhooks specification (docs.dodopayments.com,
 * "Webhooks", read 10 December 2026): HMAC-SHA256 with the secret's key over
 * `{webhook-id}.{webhook-timestamp}.{raw body}`, base64, sent in
 * `webhook-signature` as one or more space-separated `v1,<signature>`. The
 * timestamp is Unix seconds and must be within five minutes of our clock.
 */

export const DODO_ID_HEADER = 'webhook-id';
export const DODO_TIMESTAMP_HEADER = 'webhook-timestamp';
export const DODO_SIGNATURE_HEADER = 'webhook-signature';

/** Five minutes, as the Standard Webhooks libraries allow. */
export const DODO_TIMESTAMP_TOLERANCE_SECONDS = 300;
const SIGNATURE_VERSION = 'v1';
const MILLISECONDS_PER_SECOND = 1000;
const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const SHA256_BYTES = 32;
const MAX_SIGNATURES = 10;

export interface DodoSignatureHeaders {
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
}

function expectedSignature(key: Buffer, id: string, timestamp: string, rawBody: Buffer): Buffer {
  return createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest();
}

/** Whether a delivery ID is one we will store and compare. */
export function isDodoEventId(value: string | undefined): value is string {
  return value !== undefined && EVENT_ID_PATTERN.test(value);
}

/**
 * Whether a delivery was signed with our webhook key, recently.
 *
 * @param rawBody - The body exactly as received
 * @param headers - The three Standard Webhooks headers
 * @param key - The signing key: the base64 part of `whsec_...`, decoded
 * @param now - Our clock
 * @returns true only for a fresh timestamp and a matching `v1` signature, compared in constant time
 */
export function verifyDodoSignature(
  rawBody: Buffer,
  headers: DodoSignatureHeaders,
  key: Buffer,
  now: Date,
): boolean {
  const { id, timestamp, signature } = headers;
  if (!isDodoEventId(id) || !timestamp || !signature) return false;
  if (!TIMESTAMP_PATTERN.test(timestamp)) return false;
  const ageSeconds = Math.abs(now.getTime() / MILLISECONDS_PER_SECOND - Number(timestamp));
  if (ageSeconds > DODO_TIMESTAMP_TOLERANCE_SECONDS) return false;
  const expected = expectedSignature(key, id, timestamp, rawBody);
  const candidates = signature.split(' ').slice(0, MAX_SIGNATURES);
  return candidates.some((candidate) => {
    const [version, encoded] = candidate.split(',');
    if (version !== SIGNATURE_VERSION || !encoded) return false;
    const given = Buffer.from(encoded, 'base64');
    return given.length === SHA256_BYTES && timingSafeEqual(given, expected);
  });
}

/**
 * Signs a body the way Dodo does. For tests and the local fake only.
 *
 * @returns The three headers to send
 */
export function signLikeDodo(
  rawBody: Buffer | string,
  key: Buffer,
  id: string,
  now: Date,
): Record<string, string> {
  const timestamp = String(Math.floor(now.getTime() / MILLISECONDS_PER_SECOND));
  const body = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  const signature = expectedSignature(key, id, timestamp, body).toString('base64');
  return {
    [DODO_ID_HEADER]: id,
    [DODO_TIMESTAMP_HEADER]: timestamp,
    [DODO_SIGNATURE_HEADER]: `${SIGNATURE_VERSION},${signature}`,
  };
}
