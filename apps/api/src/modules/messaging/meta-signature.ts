import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Meta signs every webhook body with the app secret: `X-Hub-Signature-256:
 * sha256=<hex HMAC-SHA256 of the raw body>` (Meta docs, read 9 December 2026).
 * The check runs on the exact bytes received, before anything parses them.
 */

/** The header, lower-cased as Node gives it. */
export const META_SIGNATURE_HEADER = 'x-hub-signature-256';
const SIGNATURE_PREFIX = 'sha256=';
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Whether a webhook body was signed with our app secret.
 *
 * @param rawBody - The body exactly as received
 * @param header - The `X-Hub-Signature-256` value, if any
 * @param appSecret - The Meta app secret
 * @returns true only for a well-formed signature that matches, compared in constant time
 */
export function verifyMetaSignature(
  rawBody: Buffer,
  header: string | undefined,
  appSecret: string,
): boolean {
  if (!header?.startsWith(SIGNATURE_PREFIX)) return false;
  const given = header.slice(SIGNATURE_PREFIX.length).toLowerCase();
  // The format check also fixes the length at 32 bytes, which timingSafeEqual needs.
  if (!SHA256_HEX_PATTERN.test(given)) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(given, 'hex'));
}

/**
 * Signs a body the way Meta does. For tests and the local fake only.
 *
 * @returns The header value
 */
export function signLikeMeta(rawBody: Buffer | string, appSecret: string): string {
  return `${SIGNATURE_PREFIX}${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
}
