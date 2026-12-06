import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, parseEncryptionKey } from './secret-box';

const key = randomBytes(32);
const plaintext = Buffer.from('synthetic-totp-secret', 'utf8');
const USER_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const USER_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

describe('encryptSecret and decryptSecret', () => {
  it('round-trips a secret for the same context', () => {
    const sealed = encryptSecret(key, plaintext, USER_A);
    expect(decryptSecret(key, sealed, USER_A).equals(plaintext)).toBe(true);
  });

  it('does not store the plaintext', () => {
    const sealed = encryptSecret(key, plaintext, USER_A);
    expect(sealed).not.toContain('synthetic-totp-secret');
    expect(sealed.startsWith('v1.')).toBe(true);
  });

  it('uses a fresh IV each time', () => {
    expect(encryptSecret(key, plaintext, USER_A)).not.toBe(encryptSecret(key, plaintext, USER_A));
  });

  it('refuses a sealed value moved to another user', () => {
    const sealed = encryptSecret(key, plaintext, USER_A);
    expect(() => decryptSecret(key, sealed, USER_B)).toThrow();
  });

  it('refuses a tampered value', () => {
    const sealed = encryptSecret(key, plaintext, USER_A);
    const parts = sealed.split('.');
    const body = Buffer.from(parts[3] ?? '', 'base64url');
    body[0] = (body[0] ?? 0) ^ 1;
    parts[3] = body.toString('base64url');
    expect(() => decryptSecret(key, parts.join('.'), USER_A)).toThrow();
  });

  it('refuses a value sealed with another key', () => {
    const sealed = encryptSecret(randomBytes(32), plaintext, USER_A);
    expect(() => decryptSecret(key, sealed, USER_A)).toThrow();
  });

  it('refuses a malformed value', () => {
    expect(() => decryptSecret(key, 'v1.abc', USER_A)).toThrow(/malformed/);
  });
});

describe('parseEncryptionKey', () => {
  it('accepts 32 bytes in base64', () => {
    expect(parseEncryptionKey(key.toString('base64'))).toHaveLength(32);
  });

  it.each([
    ['16 bytes', randomBytes(16).toString('base64')],
    ['text that is not base64', 'not base64 at all!'],
  ])('refuses %s', (_case, value) => {
    expect(parseEncryptionKey(value)).toBeNull();
  });
});
