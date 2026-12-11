import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import type { ScanVerdict, Scanner } from '../platform/storage/clamav';
import {
  assertKeyBelongsToOrg,
  assertKeyInFolder,
  assertShortLived,
  newQuarantineKey,
  releasedKeyFor,
  type DocumentStorage,
  type StoredFileKind,
} from '../platform/storage/storage';

/**
 * An in-memory document store with the same key rules as the real one, for
 * tests. The test plays the browser: it puts bytes at the key a ticket named.
 */

export interface FakeStoredFile {
  bytes: Buffer;
  format: string;
  pages?: number;
  kind: StoredFileKind;
}

export interface IssuedLink {
  storageKey: string;
  ttlSeconds: number;
}

/** Makes the next stored export fail, as a store outage would. */
export interface ExportFailure {
  failNextStore: boolean;
}

export const SYNTHETIC_PDF = Buffer.from('%PDF-1.7\nsynthetic document body\n', 'latin1');
/** Marks a synthetic file the fake scanner reports as infected. Never a real signature. */
export const SYNTHETIC_MALWARE_MARKER = 'SYNTHETIC-MALWARE-MARKER';

export function createFakeStorage() {
  const files = new Map<string, FakeStoredFile>();
  const links: IssuedLink[] = [];
  const exports = new Map<string, Buffer>();
  const exportLinks: IssuedLink[] = [];
  const exportFailure: ExportFailure = { failNextStore: false };

  function stored(storageKey: string): FakeStoredFile {
    const file = files.get(storageKey);
    if (!file) throw new Error('Synthetic store: no such file');
    return file;
  }

  const storage: DocumentStorage = {
    createUploadTicket(orgId) {
      const storageKey = newQuarantineKey(orgId);
      return {
        uploadUrl: 'https://storage.synthetic.invalid/upload',
        fields: { public_id: storageKey, signature: 'synthetic-signature' },
        storageKey,
      };
    },
    createDownloadUrl({ orgId, storageKey, ttlSeconds }) {
      assertKeyInFolder(storageKey, orgId, 'documents');
      assertShortLived(ttlSeconds);
      links.push({ storageKey, ttlSeconds });
      return `https://storage.synthetic.invalid/download?expires_in=${String(ttlSeconds)}`;
    },
    describe({ orgId, storageKey }) {
      assertKeyBelongsToOrg(storageKey, orgId);
      const file = stored(storageKey);
      return Promise.resolve({
        kind: file.kind,
        bytes: file.bytes.length,
        format: file.format,
        ...(file.pages === undefined ? {} : { pages: file.pages }),
      });
    },
    openReadStream({ orgId, storageKey }) {
      assertKeyBelongsToOrg(storageKey, orgId);
      return Promise.resolve(Readable.from([stored(storageKey).bytes]));
    },
    release({ orgId, storageKey }) {
      const documentKey = releasedKeyFor(storageKey, orgId);
      files.set(documentKey, stored(storageKey));
      files.delete(storageKey);
      return Promise.resolve(documentKey);
    },
    remove({ orgId, storageKey }) {
      assertKeyInFolder(storageKey, orgId, 'quarantine');
      files.delete(storageKey);
      return Promise.resolve();
    },
    async storeExport({ orgId, storageKey, body }) {
      assertKeyInFolder(storageKey, orgId, 'exports');
      const bytes = await buffer(body);
      if (exportFailure.failNextStore) {
        exportFailure.failNextStore = false;
        throw new Error('Synthetic store: storing the export failed');
      }
      exports.set(storageKey, bytes);
      return { bytes: bytes.length };
    },
    createExportDownloadUrl({ orgId, storageKey, ttlSeconds }) {
      assertKeyInFolder(storageKey, orgId, 'exports');
      assertShortLived(ttlSeconds);
      exportLinks.push({ storageKey, ttlSeconds });
      return `https://storage.synthetic.invalid/export?expires_in=${String(ttlSeconds)}`;
    },
    removeExport({ orgId, storageKey }) {
      assertKeyInFolder(storageKey, orgId, 'exports');
      exports.delete(storageKey);
      return Promise.resolve();
    },
  };

  return {
    storage,
    files,
    links,
    /** Stored export files by key, as zip bytes. */
    exports,
    exportLinks,
    exportFailure,
    /** What the browser would do with a ticket: put a file at its key. */
    put(storageKey: string, file: Partial<FakeStoredFile> = {}): void {
      files.set(storageKey, {
        bytes: file.bytes ?? SYNTHETIC_PDF,
        format: file.format ?? 'pdf',
        pages: file.pages ?? 1,
        kind: file.kind ?? 'image',
      });
    },
  };
}

export type FakeStorage = ReturnType<typeof createFakeStorage>;

/** Reads the whole stream, as clamd does, and reports the synthetic marker as infected. */
export const fakeScanner: Scanner = async (source): Promise<ScanVerdict> => {
  const chunks: Buffer[] = [];
  for await (const chunk of source) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('latin1');
  return text.includes(SYNTHETIC_MALWARE_MARKER)
    ? { verdict: 'infected', signature: 'Synthetic.Test.Marker' }
    : { verdict: 'clean' };
};
