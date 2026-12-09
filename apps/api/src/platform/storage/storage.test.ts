import { PassThrough, Readable } from 'node:stream';
import { buffer, text } from 'node:stream/consumers';
import { v2 as cloudinary } from 'cloudinary';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCloudinaryStorage, StorageRequestError } from './cloudinary-storage';
import {
  exportKeyFor,
  assertKeyBelongsToOrg,
  assertShortLived,
  MAX_DOWNLOAD_LINK_SECONDS,
  newQuarantineKey,
  assertKeyInFolder,
  releasedKeyFor,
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

  it.each([
    ['an empty organisation', ''],
    ['an organisation that is not an ID', 'synthetic-org'],
    ['an ID in capitals', ORG_A.toUpperCase()],
    ['an ID one character short', ORG_A.slice(1)],
  ])('refuses %s, even for a key that starts with it', (_label, orgId) => {
    expect(() => assertKeyBelongsToOrg(`org/${orgId}/documents/x`, orgId)).toThrow(StorageKeyError);
  });
});

describe('assertKeyInFolder', () => {
  it.each([
    ['quarantine', `org/${ORG_A}/quarantine/file-1`],
    ['documents', `org/${ORG_A}/documents/file-1`],
  ] as const)('accepts a key in %s', (folder, key) => {
    expect(() => assertKeyInFolder(key, ORG_A, folder)).not.toThrow();
  });

  it.each([
    ['a key in the other folder', `org/${ORG_A}/documents/file-1`],
    ['a key nested deeper', `org/${ORG_A}/quarantine/file-1/extra`],
    ['a key with no ID', `org/${ORG_A}/quarantine/`],
    ['a key whose ID climbs out', `org/${ORG_A}/quarantine/..`],
    ['a key of another organisation', `org/${ORG_B}/quarantine/file-1`],
  ])('refuses %s', (_label, key) => {
    expect(() => assertKeyInFolder(key, ORG_A, 'quarantine')).toThrow(StorageKeyError);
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

  it('refuses a download link for a file still in quarantine', () => {
    expect(() =>
      storage.createDownloadUrl({
        orgId: ORG_A,
        storageKey: `org/${ORG_A}/quarantine/x`,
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

describe('releasedKeyFor', () => {
  it('moves a quarantine key to the documents folder, keeping organisation and ID', () => {
    expect(releasedKeyFor(`org/${ORG_A}/quarantine/file-1`, ORG_A)).toBe(
      `org/${ORG_A}/documents/file-1`,
    );
  });

  it.each([
    ['a released key', `org/${ORG_A}/documents/file-1`],
    ['a nested key', `org/${ORG_A}/quarantine/file-1/extra`],
    ['a key with no ID', `org/${ORG_A}/quarantine/`],
    ['another organisation’s key', `org/${ORG_B}/quarantine/file-1`],
  ])('refuses %s', (_label, key) => {
    expect(() => releasedKeyFor(key, ORG_A)).toThrow(StorageKeyError);
  });
});

describe('cloudinary storage, checking and releasing uploads', () => {
  const quarantineKey = `org/${ORG_A}/quarantine/file-1`;
  const otherOrgKey = `org/${ORG_B}/quarantine/file-1`;
  const notFound = { error: { message: 'Resource not found', http_code: 404 } };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe.each([
    ['describe', () => storage.describe({ orgId: ORG_A, storageKey: otherOrgKey })],
    [
      'openReadStream',
      () =>
        storage.openReadStream({
          orgId: ORG_A,
          storageKey: otherOrgKey,
          kind: 'image',
          format: 'pdf',
        }),
    ],
    ['release', () => storage.release({ orgId: ORG_A, storageKey: otherOrgKey, kind: 'image' })],
    ['remove', () => storage.remove({ orgId: ORG_A, storageKey: otherOrgKey, kind: 'image' })],
  ])('%s', (_method, call) => {
    it('refuses a key for another organisation before calling the store', async () => {
      const details = vi.spyOn(cloudinary.api, 'resource');
      const rename = vi.spyOn(cloudinary.uploader, 'rename');
      const destroy = vi.spyOn(cloudinary.uploader, 'destroy');
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      await expect(call()).rejects.toThrow(StorageKeyError);
      expect([details, rename, destroy, fetchSpy].map((spy) => spy.mock.calls.length)).toEqual([
        0, 0, 0, 0,
      ]);
    });
  });

  it('describes a PDF from the store records', async () => {
    vi.spyOn(cloudinary.api, 'resource').mockResolvedValue({
      bytes: 1234,
      format: 'pdf',
      pages: 3,
    });
    await expect(storage.describe({ orgId: ORG_A, storageKey: quarantineKey })).resolves.toEqual({
      kind: 'image',
      bytes: 1234,
      format: 'pdf',
      pages: 3,
    });
  });

  it('asks for the page count of an authenticated file', async () => {
    const details = vi
      .spyOn(cloudinary.api, 'resource')
      .mockResolvedValue({ bytes: 1, format: 'pdf', pages: 1 });
    await storage.describe({ orgId: ORG_A, storageKey: quarantineKey });
    expect(details).toHaveBeenCalledWith(quarantineKey, {
      resource_type: 'image',
      type: 'authenticated',
      pages: true,
    });
  });

  it('finds a file the store kept as raw, with no format', async () => {
    vi.spyOn(cloudinary.api, 'resource')
      .mockRejectedValueOnce(notFound)
      .mockResolvedValueOnce({ bytes: 99 });
    await expect(storage.describe({ orgId: ORG_A, storageKey: quarantineKey })).resolves.toEqual({
      kind: 'raw',
      bytes: 99,
      format: '',
    });
  });

  it('reports a file that is in no kind as a failed request', async () => {
    vi.spyOn(cloudinary.api, 'resource').mockRejectedValue(notFound);
    await expect(storage.describe({ orgId: ORG_A, storageKey: quarantineKey })).rejects.toThrow(
      StorageRequestError,
    );
  });

  it('does not pass on the vendor error, which carries request options', async () => {
    vi.spyOn(cloudinary.api, 'resource').mockRejectedValue({
      error: { message: 'synthetic-secret-for-tests', http_code: 500 },
      request_options: { auth: 'synthetic-secret-for-tests' },
    });
    const failure = await storage
      .describe({ orgId: ORG_A, storageKey: quarantineKey })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(StorageRequestError);
    expect(String(failure)).toBe(
      'StorageRequestError: Reading file details failed with status 500',
    );
  });

  it('streams the stored bytes through a short-lived authenticated link', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response('%PDF-synthetic'));
    vi.stubGlobal('fetch', fetchSpy);
    const stream = await storage.openReadStream({
      orgId: ORG_A,
      storageKey: quarantineKey,
      kind: 'image',
      format: 'pdf',
    });
    expect(await text(stream)).toBe('%PDF-synthetic');
    const requested = new URL(String(fetchSpy.mock.calls[0]?.[0]));
    expect(requested.searchParams.get('type')).toBe('authenticated');
    expect(requested.searchParams.get('format')).toBe('pdf');
    const expiresAt = Number(requested.searchParams.get('expires_at'));
    expect(expiresAt - Date.now() / 1000).toBeLessThanOrEqual(MAX_DOWNLOAD_LINK_SECONDS);
  });

  it('reports a failed read without the signed link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    const failure = await storage
      .openReadStream({ orgId: ORG_A, storageKey: quarantineKey, kind: 'image', format: 'pdf' })
      .catch((error: unknown) => error);
    expect(String(failure)).toBe('StorageRequestError: Reading the file failed with status 404');
  });

  it('releases a file into the documents folder, still authenticated', async () => {
    const rename = vi
      .spyOn(cloudinary.uploader, 'rename')
      .mockResolvedValue({ public_id: `org/${ORG_A}/documents/file-1`, type: 'authenticated' });
    await expect(
      storage.release({ orgId: ORG_A, storageKey: quarantineKey, kind: 'image' }),
    ).resolves.toBe(`org/${ORG_A}/documents/file-1`);
    expect(rename).toHaveBeenCalledWith(quarantineKey, `org/${ORG_A}/documents/file-1`, {
      resource_type: 'image',
      type: 'authenticated',
      to_type: 'authenticated',
      overwrite: false,
      invalidate: true,
    });
  });

  it('refuses a release the store reports as anything but authenticated', async () => {
    vi.spyOn(cloudinary.uploader, 'rename').mockResolvedValue({
      public_id: `org/${ORG_A}/documents/file-1`,
      type: 'upload',
    });
    await expect(
      storage.release({ orgId: ORG_A, storageKey: quarantineKey, kind: 'image' }),
    ).rejects.toThrow();
  });

  it('refuses to release a file that is not in quarantine', async () => {
    const rename = vi.spyOn(cloudinary.uploader, 'rename');
    await expect(
      storage.release({ orgId: ORG_A, storageKey: `org/${ORG_A}/documents/file-1`, kind: 'image' }),
    ).rejects.toThrow(StorageKeyError);
    expect(rename).not.toHaveBeenCalled();
  });

  it('refuses to remove a released document', async () => {
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy');
    await expect(
      storage.remove({ orgId: ORG_A, storageKey: `org/${ORG_A}/documents/file-1`, kind: 'image' }),
    ).rejects.toThrow(StorageKeyError);
    expect(destroy).not.toHaveBeenCalled();
  });

  it.each(['ok', 'not found'])('treats a removal answered "%s" as done', async (result) => {
    vi.spyOn(cloudinary.uploader, 'destroy').mockResolvedValue({ result });
    await expect(
      storage.remove({ orgId: ORG_A, storageKey: quarantineKey, kind: 'raw' }),
    ).resolves.toBeUndefined();
  });
});

describe('organisation exports', () => {
  const EXPORT_ID = 'cccccccccccccccccccccccc';
  const exportKey = `org/${ORG_A}/exports/${EXPORT_ID}`;

  type UploadCallback = (error?: unknown, result?: unknown) => void;

  /**
   * Stands in for Cloudinary's chunked upload: reads every byte, then answers.
   * Typed loosely and passed as `never`, because the SDK's stream class has
   * no constructor a test can use.
   */
  function chunkedUploadThat(answer: (received: Buffer) => { error?: unknown; result?: unknown }) {
    return vi.spyOn(cloudinary.uploader, 'upload_chunked_stream').mockImplementation(((
      _options: unknown,
      callback?: UploadCallback,
    ) => {
      const upload = new PassThrough();
      // A destroyed upload (the export stream failed) never answers, like the SDK.
      buffer(upload).then(
        (received) => {
          const { error, result } = answer(received);
          callback?.(error, result);
        },
        () => undefined,
      );
      return upload;
    }) as never);
  }

  const fakeChunkedUpload = (answer: { error?: unknown; result?: unknown }) =>
    chunkedUploadThat(() => answer);

  it('keys an export by organisation and request ID only', () => {
    expect(exportKeyFor(ORG_A, EXPORT_ID)).toBe(exportKey);
  });

  it.each([
    ['a climbing ID', '..'],
    ['a nested ID', 'a/b'],
    ['an empty ID', ''],
  ])('refuses %s', (_case, exportId) => {
    expect(() => exportKeyFor(ORG_A, exportId)).toThrow(StorageKeyError);
  });

  it('refuses an organisation that is not an ID', () => {
    expect(() => exportKeyFor('', EXPORT_ID)).toThrow(StorageKeyError);
  });

  it('streams the export to the store as an authenticated raw file', async () => {
    const upload = fakeChunkedUpload({ result: { type: 'authenticated', bytes: 4 } });
    const stored = await storage.storeExport({
      orgId: ORG_A,
      storageKey: exportKey,
      body: Readable.from([Buffer.from('zip!')]),
    });
    expect(stored).toEqual({ bytes: 4 });
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({
        public_id: exportKey,
        resource_type: 'raw',
        type: 'authenticated',
      }),
      expect.any(Function),
    );
  });

  it('refuses an export stored as anything but authenticated', async () => {
    fakeChunkedUpload({ result: { type: 'upload', bytes: 4 } });
    await expect(
      storage.storeExport({ orgId: ORG_A, storageKey: exportKey, body: Readable.from(['x']) }),
    ).rejects.toThrow(StorageRequestError);
  });

  it('reports a store failure with its status only', async () => {
    fakeChunkedUpload({ error: { message: 'synthetic vendor detail', http_code: 500 } });
    const failure = storage.storeExport({
      orgId: ORG_A,
      storageKey: exportKey,
      body: Readable.from(['x']),
    });
    await expect(failure).rejects.toThrow('Storing the export failed with status 500');
    await expect(failure).rejects.not.toThrow(/synthetic vendor detail/);
  });

  it('fails when the export stream fails, without its cause', async () => {
    fakeChunkedUpload({ result: { type: 'authenticated', bytes: 1 } });
    const body = new PassThrough();
    const failure = storage.storeExport({ orgId: ORG_A, storageKey: exportKey, body });
    body.destroy(new Error('https://synthetic.invalid/signed-url'));
    await expect(failure).rejects.toThrow('The export stream failed before it was stored');
  });

  describe.each([
    ['another organisation’s export', `org/${ORG_B}/exports/${EXPORT_ID}`],
    ['a released document', `org/${ORG_A}/documents/${EXPORT_ID}`],
    ['a quarantined file', `org/${ORG_A}/quarantine/${EXPORT_ID}`],
  ])('with %s', (_case, key) => {
    it('refuses to store it before calling the store', async () => {
      const upload = fakeChunkedUpload({ result: { type: 'authenticated', bytes: 1 } });
      await expect(
        storage.storeExport({ orgId: ORG_A, storageKey: key, body: Readable.from(['x']) }),
      ).rejects.toThrow(StorageKeyError);
      expect(upload).not.toHaveBeenCalled();
    });

    it('refuses a download link', () => {
      expect(() =>
        storage.createExportDownloadUrl({ orgId: ORG_A, storageKey: key, ttlSeconds: 60 }),
      ).toThrow(StorageKeyError);
    });

    it('refuses to remove it before calling the store', async () => {
      const destroy = vi.spyOn(cloudinary.uploader, 'destroy');
      await expect(storage.removeExport({ orgId: ORG_A, storageKey: key })).rejects.toThrow(
        StorageKeyError,
      );
      expect(destroy).not.toHaveBeenCalled();
    });
  });

  it('creates an export link that expires', () => {
    const url = storage.createExportDownloadUrl({
      orgId: ORG_A,
      storageKey: exportKey,
      ttlSeconds: MAX_DOWNLOAD_LINK_SECONDS,
    });
    expect(url).toContain('expires_at=');
    expect(url).toContain('authenticated');
    expect(url).not.toContain('synthetic-secret-for-tests');
  });

  it.each([0, MAX_DOWNLOAD_LINK_SECONDS + 1, 3600])(
    'refuses an export link of %s seconds',
    (ttl) => {
      expect(() =>
        storage.createExportDownloadUrl({ orgId: ORG_A, storageKey: exportKey, ttlSeconds: ttl }),
      ).toThrow(StorageKeyError);
    },
  );

  it('removes an export as an authenticated raw file', async () => {
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy').mockResolvedValue({ result: 'ok' });
    await storage.removeExport({ orgId: ORG_A, storageKey: exportKey });
    expect(destroy).toHaveBeenCalledWith(exportKey, {
      resource_type: 'raw',
      type: 'authenticated',
      invalidate: true,
    });
  });

  it('treats an export already gone as removed', async () => {
    vi.spyOn(cloudinary.uploader, 'destroy').mockResolvedValue({ result: 'not found' });
    await expect(
      storage.removeExport({ orgId: ORG_A, storageKey: exportKey }),
    ).resolves.toBeUndefined();
  });

  it('keeps the stored bytes as the stream sent them', async () => {
    const received: Buffer[] = [];
    chunkedUploadThat((all) => {
      received.push(all);
      return { result: { type: 'authenticated', bytes: all.length } };
    });
    await storage.storeExport({
      orgId: ORG_A,
      storageKey: exportKey,
      body: Readable.from([Buffer.from('first '), Buffer.from('second')]),
    });
    expect(Buffer.concat(received).toString()).toBe('first second');
  });
});
