import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey, openField } from '../../platform/field-encryption';
import { deriveWhatsAppTokenKey, openAccessToken, sealAccessToken } from './whatsapp-token';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const TOKEN = 'synthetic-access-token-000';

describe('WhatsApp token sealing', () => {
  const rawKey = randomBytes(32);
  const key = deriveWhatsAppTokenKey(rawKey);

  it('opens what it sealed for the same organisation', () => {
    const sealed = sealAccessToken(key, TOKEN, ORG_A);
    expect(sealed).not.toContain(TOKEN);
    expect(openAccessToken(key, sealed, ORG_A)).toBe(TOKEN);
  });

  it('refuses a token sealed for another organisation', () => {
    const sealed = sealAccessToken(key, TOKEN, ORG_A);
    expect(() => openAccessToken(key, sealed, ORG_B)).toThrow();
  });

  it('refuses a token sealed under another WhatsApp key', () => {
    const sealed = sealAccessToken(deriveWhatsAppTokenKey(randomBytes(32)), TOKEN, ORG_A);
    expect(() => openAccessToken(key, sealed, ORG_A)).toThrow();
  });

  it('uses a key distinct from the field key derived from the same bytes', () => {
    const sealed = sealAccessToken(key, TOKEN, ORG_A);
    const binding = { orgId: ORG_A, model: 'ChannelAccount', field: 'accessToken' };
    expect(() => openField(deriveFieldKey(rawKey), sealed, binding)).toThrow();
  });
});
