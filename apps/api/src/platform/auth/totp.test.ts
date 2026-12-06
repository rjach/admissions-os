import { describe, expect, it } from 'vitest';
import {
  base32Encode,
  buildOtpauthUri,
  createTotpSecret,
  totpAt,
  totpStepAt,
  verifyTotp,
} from './totp';

// RFC 6238 Appendix B, SHA-1 rows. The RFC prints 8 digits; 6-digit codes are the last 6.
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');
const RFC_VECTORS: [number, string][] = [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
];

const atSeconds = (seconds: number) => new Date(seconds * 1000);

describe('totpAt', () => {
  it.each(RFC_VECTORS)('matches RFC 6238 at %i seconds', (seconds, code) => {
    expect(totpAt(RFC_SECRET, atSeconds(seconds))).toBe(code);
  });
});

describe('verifyTotp', () => {
  const now = atSeconds(1111111111);
  const step = totpStepAt(now);

  it('accepts the current code and returns its step', () => {
    expect(verifyTotp(RFC_SECRET, '050471', now, null)).toBe(step);
  });

  it.each([
    ['previous', -1],
    ['next', 1],
  ])('accepts the %s step for clock drift', (_name, offset) => {
    const code = totpAt(RFC_SECRET, atSeconds((step + offset) * 30));
    expect(verifyTotp(RFC_SECRET, code, now, null)).toBe(step + offset);
  });

  it('refuses a code two steps away', () => {
    const code = totpAt(RFC_SECRET, atSeconds((step - 2) * 30));
    expect(verifyTotp(RFC_SECRET, code, now, null)).toBeNull();
  });

  it('refuses a code for a step already used', () => {
    expect(verifyTotp(RFC_SECRET, '050471', now, step)).toBeNull();
  });

  it('refuses a code for a step before the last one used', () => {
    const previous = totpAt(RFC_SECRET, atSeconds((step - 1) * 30));
    expect(verifyTotp(RFC_SECRET, previous, now, step)).toBeNull();
  });

  it('accepts the next step after the last one used', () => {
    const next = totpAt(RFC_SECRET, atSeconds((step + 1) * 30));
    expect(verifyTotp(RFC_SECRET, next, now, step)).toBe(step + 1);
  });

  it.each(['', '12345', '1234567', 'abcdef', '05047 '])(
    'refuses the malformed code "%s"',
    (code) => {
      expect(verifyTotp(RFC_SECRET, code, now, null)).toBeNull();
    },
  );
});

describe('base32Encode', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes "%s" as RFC 4648 without padding', (input, expected) => {
    expect(base32Encode(Buffer.from(input, 'ascii'))).toBe(expected);
  });
});

describe('createTotpSecret', () => {
  it('returns 20 random bytes', () => {
    const first = createTotpSecret();
    expect(first).toHaveLength(20);
    expect(first.equals(createTotpSecret())).toBe(false);
  });
});

describe('buildOtpauthUri', () => {
  it('names the issuer and a neutral label, never an email', () => {
    const uri = buildOtpauthUri(Buffer.from('foobar', 'ascii'));
    expect(uri).toBe(
      'otpauth://totp/Admissions%20OS:Staff%20sign-in?secret=MZXW6YTBOI&issuer=Admissions%20OS&algorithm=SHA1&digits=6&period=30',
    );
  });
});
