import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Encryption for secrets we must be able to read back, such as TOTP secrets.
 * AES-256-GCM with a random IV. The owner's ID is bound in as associated data,
 * so a sealed value copied onto another user's record does not decrypt.
 */

const CIPHER = 'aes-256-gcm';
const VERSION = 'v1';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const SEALED_PARTS = 4;

/**
 * Reads the encryption key from configuration.
 *
 * @param base64 - The key as base64
 * @returns The 32-byte key, or null when the value is not exactly 32 bytes of base64
 */
export function parseEncryptionKey(base64: string): Buffer | null {
  const key = Buffer.from(base64, 'base64');
  const roundTrips = key.toString('base64') === base64;
  return roundTrips && key.length === KEY_BYTES ? key : null;
}

/**
 * Seals a secret.
 *
 * @param key - 32-byte key
 * @param plaintext - The secret
 * @param ownerId - The record the secret belongs to
 * @returns `v1.iv.tag.ciphertext`, each part base64url
 */
export function encryptSecret(key: Buffer, plaintext: Buffer, ownerId: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER, key, iv);
  cipher.setAAD(Buffer.from(ownerId, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ciphertext]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

/**
 * Opens a sealed secret.
 *
 * @param key - The key it was sealed with
 * @param sealed - A value from encryptSecret
 * @param ownerId - The record it must belong to
 * @returns The secret
 * @throws Error when the value is malformed, altered, sealed with another key or for another owner
 */
export function decryptSecret(key: Buffer, sealed: string, ownerId: string): Buffer {
  const parts = sealed.split('.');
  const [version, iv, tag, ciphertext] = parts;
  if (parts.length !== SEALED_PARTS || version !== VERSION || !iv || !tag || !ciphertext) {
    throw new Error('Sealed secret is malformed.');
  }
  const decipher = createDecipheriv(CIPHER, key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(ownerId, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]);
}
