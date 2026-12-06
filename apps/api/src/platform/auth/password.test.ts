import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

const SYNTHETIC_PASSWORD = 'synthetic-password-000';

describe('hashPassword', () => {
  it('writes a self-describing scrypt string with the agreed cost', async () => {
    const stored = await hashPassword(SYNTHETIC_PASSWORD);
    const [algorithm, cost, blockSize, parallelism, salt, hash] = stored.split('$');
    expect([algorithm, cost, blockSize, parallelism]).toEqual(['scrypt', '32768', '8', '1']);
    expect(Buffer.from(salt ?? '', 'base64')).toHaveLength(16);
    expect(Buffer.from(hash ?? '', 'base64')).toHaveLength(64);
  });

  it('never contains the password', async () => {
    expect(await hashPassword(SYNTHETIC_PASSWORD)).not.toContain(SYNTHETIC_PASSWORD);
  });

  it('salts each hash, so the same password gives different strings', async () => {
    const first = await hashPassword(SYNTHETIC_PASSWORD);
    const second = await hashPassword(SYNTHETIC_PASSWORD);
    expect(first).not.toBe(second);
  });
});

describe('verifyPassword', () => {
  it('accepts the password that was hashed', async () => {
    const stored = await hashPassword(SYNTHETIC_PASSWORD);
    expect(await verifyPassword(SYNTHETIC_PASSWORD, stored)).toBe(true);
  });

  it('refuses a different password', async () => {
    const stored = await hashPassword(SYNTHETIC_PASSWORD);
    expect(await verifyPassword('synthetic-password-001', stored)).toBe(false);
  });

  it.each([
    ['an empty string', ''],
    ['another algorithm', 'bcrypt$10$abc'],
    ['missing parts', 'scrypt$32768$8$1$c2FsdA=='],
    ['a cost that is not a power of two', 'scrypt$1000$8$1$c2FsdA==$aGFzaA=='],
    ['a cost far above ours', 'scrypt$1073741824$8$1$c2FsdA==$aGFzaA=='],
  ])('refuses a stored value with %s', async (_case, stored) => {
    expect(await verifyPassword(SYNTHETIC_PASSWORD, stored)).toBe(false);
  });
});
