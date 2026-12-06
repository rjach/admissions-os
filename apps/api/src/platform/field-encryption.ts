import { hkdfSync } from 'node:crypto';
import { decryptSecret, encryptSecret } from './auth/secret-box';

/**
 * Field-level encryption for `sensitive` columns such as a passport number
 * (docs/04-data-model.md, binding rule 7). AES-256-GCM through secret-box.
 *
 * The key is derived from AUTH_ENCRYPTION_KEY with HKDF-SHA256 under its own
 * label, so it is never the key that seals TOTP secrets, and no new secret has
 * to be configured. A separate key from a key management service is still the
 * target (docs/08-security-soc2.md); the version in the label lets values
 * sealed now be told apart from values sealed under that key later.
 *
 * Every value is bound to its organisation, model and field as associated
 * data, so a sealed value copied to another organisation or another field
 * does not open.
 */

const HASH = 'sha256';
const KEY_BYTES = 32;
const FIELD_KEY_LABEL = 'aos/field-encryption/v1';
// HKDF salt. Fixed and public by design: the input key is already uniformly random.
const FIELD_KEY_SALT = Buffer.alloc(0);

/** A key for sealing fields. A distinct type, so the auth key cannot be passed by mistake. */
export interface FieldKey {
  readonly fieldKey: Buffer;
}

/** Where a sealed value lives. All three must match to open it. */
export interface FieldBinding {
  orgId: string;
  model: string;
  field: string;
}

/**
 * Derives the field key from the configured encryption key.
 *
 * @param authEncryptionKey - The 32-byte AUTH_ENCRYPTION_KEY
 * @returns The field key
 */
export function deriveFieldKey(authEncryptionKey: Buffer): FieldKey {
  const derived = hkdfSync(HASH, authEncryptionKey, FIELD_KEY_SALT, FIELD_KEY_LABEL, KEY_BYTES);
  return { fieldKey: Buffer.from(derived) };
}

function bindingText(binding: FieldBinding): string {
  return `${binding.orgId}:${binding.model}.${binding.field}`;
}

/**
 * Seals a sensitive value for storage.
 *
 * @param key - The field key
 * @param value - The value in clear
 * @param binding - Organisation, model and field it belongs to
 * @returns The sealed value, safe to store
 */
export function sealField(key: FieldKey, value: string, binding: FieldBinding): string {
  return encryptSecret(key.fieldKey, Buffer.from(value, 'utf8'), bindingText(binding));
}

/**
 * Opens a sealed value. Call only on an audited path.
 *
 * @param key - The field key
 * @param sealed - A value from sealField
 * @param binding - Organisation, model and field it must belong to
 * @returns The value in clear
 * @throws Error when the value was altered, or sealed for another organisation, model or field
 */
export function openField(key: FieldKey, sealed: string, binding: FieldBinding): string {
  return decryptSecret(key.fieldKey, sealed, bindingText(binding)).toString('utf8');
}
