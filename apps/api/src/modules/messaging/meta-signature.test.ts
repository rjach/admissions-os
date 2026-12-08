import * as crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { signLikeMeta, verifyMetaSignature } from './meta-signature';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof crypto>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});

const APP_SECRET = 'synthetic-app-secret-0000';
const BODY = Buffer.from('{"object":"whatsapp_business_account","entry":[]}', 'utf8');

describe('verifyMetaSignature', () => {
  it('accepts a body signed with the app secret', () => {
    expect(verifyMetaSignature(BODY, signLikeMeta(BODY, APP_SECRET), APP_SECRET)).toBe(true);
  });

  it('accepts the hex in upper case', () => {
    const header = signLikeMeta(BODY, APP_SECRET);
    const upper = `sha256=${header.slice('sha256='.length).toUpperCase()}`;
    expect(verifyMetaSignature(BODY, upper, APP_SECRET)).toBe(true);
  });

  it('refuses a body signed with another secret', () => {
    const header = signLikeMeta(BODY, 'synthetic-other-secret-0000');
    expect(verifyMetaSignature(BODY, header, APP_SECRET)).toBe(false);
  });

  it('refuses a body changed after signing', () => {
    const header = signLikeMeta(BODY, APP_SECRET);
    const tampered = Buffer.from(BODY.toString('utf8').replace('[]', '[{}]'), 'utf8');
    expect(verifyMetaSignature(tampered, header, APP_SECRET)).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['without the prefix', signLikeMeta(BODY, APP_SECRET).slice('sha256='.length)],
    ['with the SHA-1 prefix', signLikeMeta(BODY, APP_SECRET).replace('sha256=', 'sha1=')],
    ['too short', signLikeMeta(BODY, APP_SECRET).slice(0, -2)],
    ['too long', `${signLikeMeta(BODY, APP_SECRET)}00`],
    ['not hex', `sha256=${'z'.repeat(64)}`],
  ])('refuses a header that is %s', (_label, header) => {
    expect(verifyMetaSignature(BODY, header, APP_SECRET)).toBe(false);
  });

  it('compares the signature in constant time', () => {
    const compare = vi.mocked(crypto.timingSafeEqual);
    compare.mockClear();
    verifyMetaSignature(BODY, signLikeMeta(BODY, 'synthetic-other-secret-0000'), APP_SECRET);
    expect(compare).toHaveBeenCalledTimes(1);
  });
});
