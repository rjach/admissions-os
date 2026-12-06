import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TOKEN_BYTES = 32;

/**
 * A new unguessable token for a session or an invite. Only its hash is stored.
 *
 * @returns 32 random bytes as base64url
 */
export function createToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/**
 * The form a token is stored and looked up in.
 *
 * @param token - The token as the client holds it
 * @returns SHA-256 as lowercase hex
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Compares two stored token hashes in constant time.
 *
 * @returns true only when both are equal
 */
export function tokenHashesMatch(expected: string, actual: string): boolean {
  const expectedBytes = Buffer.from(expected, 'utf8');
  const actualBytes = Buffer.from(actual, 'utf8');
  if (expectedBytes.length !== actualBytes.length) return false;
  return timingSafeEqual(expectedBytes, actualBytes);
}
