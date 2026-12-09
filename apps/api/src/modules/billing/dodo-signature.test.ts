import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DODO_ID_HEADER,
  DODO_SIGNATURE_HEADER,
  DODO_TIMESTAMP_HEADER,
  signLikeDodo,
  verifyDodoSignature,
} from './dodo-signature';

const KEY = randomBytes(32);
const NOW = new Date('2027-01-10T08:00:00.000Z');
const BODY = Buffer.from('{"type":"subscription.active"}');
const EVENT_ID = 'evt_synthetic_000';

function headersFor(body: Buffer, key: Buffer, at: Date) {
  const signed = signLikeDodo(body, key, EVENT_ID, at);
  return {
    id: signed[DODO_ID_HEADER],
    timestamp: signed[DODO_TIMESTAMP_HEADER],
    signature: signed[DODO_SIGNATURE_HEADER],
  };
}

describe('verifyDodoSignature', () => {
  it('accepts a body signed with our key just now', () => {
    expect(verifyDodoSignature(BODY, headersFor(BODY, KEY, NOW), KEY, NOW)).toBe(true);
  });

  it('refuses a body signed with another key', () => {
    expect(verifyDodoSignature(BODY, headersFor(BODY, randomBytes(32), NOW), KEY, NOW)).toBe(false);
  });

  it('refuses a body changed after signing', () => {
    const headers = headersFor(BODY, KEY, NOW);
    expect(verifyDodoSignature(Buffer.from('{"type":"x"}'), headers, KEY, NOW)).toBe(false);
  });

  it.each([
    ['five minutes old', -300_000, true],
    ['five minutes and a second old', -301_000, false],
    ['five minutes and a second ahead', 301_000, false],
  ])('treats a timestamp %s as fresh: %s', (_label, offsetMs, fresh) => {
    const signedAt = new Date(NOW.getTime() + offsetMs);
    expect(verifyDodoSignature(BODY, headersFor(BODY, KEY, signedAt), KEY, NOW)).toBe(fresh);
  });

  it('accepts when one of several space-separated signatures matches', () => {
    const headers = headersFor(BODY, KEY, NOW);
    const signature = `v1,${randomBytes(32).toString('base64')} ${headers.signature ?? ''}`;
    expect(verifyDodoSignature(BODY, { ...headers, signature }, KEY, NOW)).toBe(true);
  });

  it('refuses another signature version', () => {
    const headers = headersFor(BODY, KEY, NOW);
    const signature = (headers.signature ?? '').replace('v1,', 'v1a,');
    expect(verifyDodoSignature(BODY, { ...headers, signature }, KEY, NOW)).toBe(false);
  });

  it.each(['id', 'timestamp', 'signature'] as const)('refuses a missing %s header', (header) => {
    const headers = { ...headersFor(BODY, KEY, NOW), [header]: undefined };
    expect(verifyDodoSignature(BODY, headers, KEY, NOW)).toBe(false);
  });
});
