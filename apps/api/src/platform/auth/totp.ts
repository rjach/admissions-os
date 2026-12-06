import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Time-based one-time passwords, RFC 6238: HMAC-SHA-1, 6 digits, 30-second
 * steps. Works with every common authenticator app.
 */

const STEP_SECONDS = 30;
const DIGITS = 6;
const MODULUS = 10 ** DIGITS;
const SECRET_BYTES = 20;
const COUNTER_BYTES = 8;
// One step either side allows for a phone clock that is up to 30 seconds off.
const ALLOWED_DRIFT_STEPS = 1;
const CODE_PATTERN = /^\d{6}$/;
const ISSUER = 'Admissions OS';
// The label is what the authenticator app shows. It is not the email: the app
// may sync to a cloud backup, and an email there is personal data we do not need.
const ACCOUNT_LABEL = 'Staff sign-in';
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BITS_PER_BASE32_CHARACTER = 5;
const BASE32_MASK = 0b11111;

/** A new random TOTP secret. */
export function createTotpSecret(): Buffer {
  return randomBytes(SECRET_BYTES);
}

/** The 30-second step a moment falls in. */
export function totpStepAt(moment: Date): number {
  return Math.floor(moment.getTime() / 1000 / STEP_SECONDS);
}

function codeForStep(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(COUNTER_BYTES);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  // Dynamic truncation, RFC 4226 section 5.3.
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % MODULUS).padStart(DIGITS, '0');
}

/**
 * The code an authenticator shows at a moment.
 *
 * @param secret - The shared secret
 * @param moment - The time to compute the code for
 * @returns Six digits
 */
export function totpAt(secret: Buffer, moment: Date): string {
  return codeForStep(secret, totpStepAt(moment));
}

/**
 * Checks a code against the previous, current and next step.
 *
 * @param secret - The shared secret
 * @param code - What the person typed
 * @param now - The current time
 * @param lastUsedStep - The step of the last accepted code, or null. A code for
 *   this step or an earlier one is refused, so an overheard code cannot be replayed
 * @returns The matched step, to be stored as the new last used step, or null
 */
export function verifyTotp(
  secret: Buffer,
  code: string,
  now: Date,
  lastUsedStep: number | null,
): number | null {
  if (!CODE_PATTERN.test(code)) return null;
  const currentStep = totpStepAt(now);
  for (let offset = -ALLOWED_DRIFT_STEPS; offset <= ALLOWED_DRIFT_STEPS; offset++) {
    const step = currentStep + offset;
    if (lastUsedStep !== null && step <= lastUsedStep) continue;
    const expected = Buffer.from(codeForStep(secret, step));
    if (timingSafeEqual(expected, Buffer.from(code))) return step;
  }
  return null;
}

/**
 * RFC 4648 base32 without padding, the form authenticator apps expect.
 *
 * @param bytes - Bytes to encode
 * @returns Upper-case base32 text
 */
export function base32Encode(bytes: Buffer): string {
  let output = '';
  let buffer = 0;
  let bitsInBuffer = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsInBuffer += 8;
    while (bitsInBuffer >= BITS_PER_BASE32_CHARACTER) {
      bitsInBuffer -= BITS_PER_BASE32_CHARACTER;
      output += BASE32_ALPHABET.charAt((buffer >> bitsInBuffer) & BASE32_MASK);
    }
  }
  if (bitsInBuffer > 0) {
    output += BASE32_ALPHABET.charAt(
      (buffer << (BITS_PER_BASE32_CHARACTER - bitsInBuffer)) & BASE32_MASK,
    );
  }
  return output;
}

/**
 * The `otpauth://` link an authenticator app reads from a QR code.
 *
 * @param secret - The shared secret
 * @returns The link, with a neutral account label
 */
export function buildOtpauthUri(secret: Buffer): string {
  const issuer = encodeURIComponent(ISSUER);
  const label = `${issuer}:${encodeURIComponent(ACCOUNT_LABEL)}`;
  const parameters = [
    `secret=${base32Encode(secret)}`,
    `issuer=${issuer}`,
    'algorithm=SHA1',
    `digits=${DIGITS}`,
    `period=${STEP_SECONDS}`,
  ].join('&');
  return `otpauth://totp/${label}?${parameters}`;
}
