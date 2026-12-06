import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret } from './auth/secret-box';
import { deriveFieldKey, openField, sealField } from './field-encryption';

const SYNTHETIC_PASSPORT = 'SYNTHETIC-PASSPORT-000';
const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const binding = { orgId: ORG_A, model: 'Student', field: 'passportNumber' };

describe('field encryption', () => {
  const authKey = randomBytes(32);
  const key = deriveFieldKey(authKey);

  it('opens what it sealed', () => {
    const sealed = sealField(key, SYNTHETIC_PASSPORT, binding);
    expect(openField(key, sealed, binding)).toBe(SYNTHETIC_PASSPORT);
  });

  it('never stores the value in clear', () => {
    expect(sealField(key, SYNTHETIC_PASSPORT, binding)).not.toContain(SYNTHETIC_PASSPORT);
  });

  it('refuses a value copied to another organisation', () => {
    const sealed = sealField(key, SYNTHETIC_PASSPORT, binding);
    expect(() => openField(key, sealed, { ...binding, orgId: ORG_B })).toThrow();
  });

  it('refuses a value copied to another field', () => {
    const sealed = sealField(key, SYNTHETIC_PASSPORT, binding);
    expect(() => openField(key, sealed, { ...binding, field: 'dateOfBirth' })).toThrow();
  });

  it('uses a key distinct from the auth key', () => {
    const sealed = sealField(key, SYNTHETIC_PASSPORT, binding);
    expect(() => decryptSecret(authKey, sealed, `${ORG_A}:Student.passportNumber`)).toThrow();
  });

  it('derives the same key from the same auth key', () => {
    const sealed = sealField(key, SYNTHETIC_PASSPORT, binding);
    expect(openField(deriveFieldKey(authKey), sealed, binding)).toBe(SYNTHETIC_PASSPORT);
  });
});
