import { describe, expect, it } from 'vitest';
import { createCloudinaryStorage } from './cloudinary-storage';
import {
  assertKeyBelongsToOrg,
  assertShortLived,
  MAX_DOWNLOAD_LINK_SECONDS,
  newQuarantineKey,
  StorageKeyError,
} from './storage';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

// Synthetic credentials. Signing is local, so no request is made.
const storage = createCloudinaryStorage({
  cloudName: 'synthetic-cloud',
  apiKey: '000000000000000',
  apiSecret: 'synthetic-secret-for-tests',
});

describe('storage keys', () => {
  it('puts a new upload in the organisation quarantine folder', () => {
    expect(newQuarantineKey(ORG_A)).toMatch(new RegExp(`^org/${ORG_A}/quarantine/[0-9a-f-]{36}$`));
  });

  it('never repeats a key', () => {
    expect(newQuarantineKey(ORG_A)).not.toBe(newQuarantineKey(ORG_A));
  });

  it('accepts a key in the organisation folder', () => {
    expect(() => assertKeyBelongsToOrg(`org/${ORG_A}/documents/x`, ORG_A)).not.toThrow();
  });

  it.each([
    ['another organisation', `org/${ORG_B}/documents/x`],
    ['a prefix look-alike', `org/${ORG_A}extra/documents/x`],
    ['a path that climbs out', `org/${ORG_A}/../${ORG_B}/documents/x`],
    ['no organisation at all', 'documents/x'],
  ])('refuses a key for %s', (_label, key) => {
    expect(() => assertKeyBelongsToOrg(key, ORG_A)).toThrow(StorageKeyError);
  });
});

describe('download link lifetime', () => {
  it('accepts up to the maximum', () => {
    expect(() => assertShortLived(MAX_DOWNLOAD_LINK_SECONDS)).not.toThrow();
  });

  it.each([0, -1, 1.5, MAX_DOWNLOAD_LINK_SECONDS + 1])('refuses %s seconds', (seconds) => {
    expect(() => assertShortLived(seconds)).toThrow(StorageKeyError);
  });
});

describe('cloudinary storage', () => {
  it('signs an upload into the organisation quarantine as an authenticated file', () => {
    const ticket = storage.createUploadTicket(ORG_A);
    expect(ticket.storageKey.startsWith(`org/${ORG_A}/quarantine/`)).toBe(true);
    expect(ticket.fields).toMatchObject({
      public_id: ticket.storageKey,
      type: 'authenticated',
      overwrite: 'false',
    });
    expect(ticket.fields.signature).toMatch(/^[0-9a-f]+$/);
  });

  it('never puts the API secret in the ticket', () => {
    const ticket = storage.createUploadTicket(ORG_A);
    expect(JSON.stringify(ticket)).not.toContain('synthetic-secret-for-tests');
  });

  it('creates a download link that expires', () => {
    const url = storage.createDownloadUrl({
      orgId: ORG_A,
      storageKey: `org/${ORG_A}/documents/x`,
      kind: 'raw',
      ttlSeconds: 60,
    });
    expect(url).toContain('expires_at=');
    expect(url).toContain('authenticated');
    expect(url).not.toContain('synthetic-secret-for-tests');
  });

  it('refuses a download link for another organisation’s file', () => {
    expect(() =>
      storage.createDownloadUrl({
        orgId: ORG_A,
        storageKey: `org/${ORG_B}/documents/x`,
        kind: 'raw',
        ttlSeconds: 60,
      }),
    ).toThrow(StorageKeyError);
  });

  it('refuses a long-lived download link', () => {
    expect(() =>
      storage.createDownloadUrl({
        orgId: ORG_A,
        storageKey: `org/${ORG_A}/documents/x`,
        kind: 'raw',
        ttlSeconds: 3600,
      }),
    ).toThrow(StorageKeyError);
  });
});
