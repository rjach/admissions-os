import { describe, expect, it } from 'vitest';
import { createToken, hashToken, tokenHashesMatch } from './tokens';

describe('createToken', () => {
  it('returns 32 random bytes as base64url', () => {
    const token = createToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(createToken()).not.toBe(token);
  });
});

describe('hashToken', () => {
  it('stores SHA-256 as hex', () => {
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('tokenHashesMatch', () => {
  it('matches equal hashes', () => {
    expect(tokenHashesMatch(hashToken('a'), hashToken('a'))).toBe(true);
  });

  it.each([
    ['a different hash', hashToken('b')],
    ['a shorter value', 'abc'],
    ['an empty value', ''],
  ])('refuses %s', (_case, other) => {
    expect(tokenHashesMatch(hashToken('a'), other)).toBe(false);
  });
});
