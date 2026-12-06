import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { captureLogs } from '../../test/log-capture';
import { checkUpload, type UploadCheckDependencies } from './check-upload';
import { type ScanVerdict } from './clamav';
import { type StoredFileDescription } from './storage';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_PAGES } from './upload-check';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const QUARANTINE_KEY = `org/${ORG_A}/quarantine/file-1`;
const DOCUMENT_KEY = `org/${ORG_A}/documents/file-1`;
const PDF_BYTES = '%PDF-1.7\nsynthetic body';

interface FakeStore {
  deps: UploadCheckDependencies;
  calls: string[];
  scanned: string[];
  lines: string[];
}

interface FakeOptions {
  description?: StoredFileDescription | Error;
  content?: string[];
  verdict?: ScanVerdict;
  releaseFails?: boolean;
}

/** A store holding one quarantined file, and a scanner that reads the whole stream. */
function fakeStore(options: FakeOptions = {}): FakeStore {
  const calls: string[] = [];
  const scanned: string[] = [];
  const { logger, lines } = captureLogs();
  const description = options.description ?? { kind: 'image', bytes: 100, format: 'pdf', pages: 2 };
  const deps: UploadCheckDependencies = {
    logger,
    storage: {
      describe: (file) => {
        calls.push(`describe ${file.storageKey}`);
        return description instanceof Error
          ? Promise.reject(description)
          : Promise.resolve(description);
      },
      openReadStream: (file) => {
        calls.push(`read ${file.kind} ${file.format}`);
        const parts = options.content ?? [PDF_BYTES];
        return Promise.resolve(Readable.from(parts.map((part) => Buffer.from(part, 'latin1'))));
      },
      release: (file) => {
        calls.push(`release ${file.storageKey}`);
        return options.releaseFails
          ? Promise.reject(new Error('synthetic release failure'))
          : Promise.resolve(DOCUMENT_KEY);
      },
      remove: (file) => {
        calls.push(`remove ${file.kind} ${file.storageKey}`);
        return Promise.resolve();
      },
    },
    scan: async (source) => {
      for await (const chunk of source) scanned.push(Buffer.from(chunk).toString('latin1'));
      return options.verdict ?? { verdict: 'clean' };
    },
  };
  return { deps, calls, scanned, lines };
}

const file = { orgId: ORG_A, storageKey: QUARANTINE_KEY };

describe('checkUpload', () => {
  it('releases a clean file and returns its new key', async () => {
    const store = fakeStore();
    await expect(checkUpload(file, store.deps)).resolves.toEqual({
      status: 'clean',
      storageKey: DOCUMENT_KEY,
    });
    expect(store.calls).toEqual([
      `describe ${QUARANTINE_KEY}`,
      'read image pdf',
      `release ${QUARANTINE_KEY}`,
    ]);
  });

  it('streams every byte to the scanner once', async () => {
    const store = fakeStore({ content: ['%PD', 'F-1.7', '\nrest'] });
    await checkUpload(file, store.deps);
    expect(store.scanned.join('')).toBe('%PDF-1.7\nrest');
  });

  it('reads the type from bytes split across chunks', async () => {
    const store = fakeStore({ content: ['%', 'P', 'D', 'F', '-1.7'] });
    await expect(checkUpload(file, store.deps)).resolves.toMatchObject({ status: 'clean' });
  });

  it.each([
    [
      'type, from the stored format',
      { description: { kind: 'raw', bytes: 100, format: '' } },
      'type',
      'raw',
    ],
    [
      'size',
      { description: { kind: 'image', bytes: MAX_UPLOAD_BYTES + 1, format: 'pdf', pages: 1 } },
      'size',
      'image',
    ],
    [
      'pages',
      {
        description: { kind: 'image', bytes: 100, format: 'pdf', pages: MAX_UPLOAD_PAGES + 1 },
      },
      'pages',
      'image',
    ],
    ['type, from the bytes', { content: ['<html><body>synthetic'] }, 'type', 'image'],
    [
      'malware',
      { verdict: { verdict: 'infected', signature: 'Synthetic.Signature' } },
      'malware',
      'image',
    ],
    [
      'size, found while streaming',
      { verdict: { verdict: 'failed', problem: 'too_large' } },
      'size',
      'image',
    ],
  ] satisfies [string, FakeOptions, string, string][])(
    'rejects and removes a file over its %s',
    async (_label, options, reason, kind) => {
      const store = fakeStore(options);
      await expect(checkUpload(file, store.deps)).resolves.toEqual({ status: 'rejected', reason });
      expect(store.calls.at(-1)).toBe(`remove ${kind} ${QUARANTINE_KEY}`);
      expect(store.calls.some((call) => call.startsWith('release'))).toBe(false);
    },
  );

  it.each([
    ['the store cannot describe it', { description: new Error('synthetic store failure') }],
    ['the scanner cannot be reached', { verdict: { verdict: 'failed', problem: 'unreachable' } }],
    ['no scanner is configured', { verdict: { verdict: 'failed', problem: 'not_configured' } }],
    ['the scan times out', { verdict: { verdict: 'failed', problem: 'timeout' } }],
    ['the release fails', { releaseFails: true }],
    ['a PDF has no page count', { description: { kind: 'image', bytes: 100, format: 'pdf' } }],
  ] satisfies [string, FakeOptions][])(
    'leaves the file in quarantine as unreadable when %s',
    async (_label, options) => {
      const store = fakeStore(options);
      await expect(checkUpload(file, store.deps)).resolves.toEqual({
        status: 'rejected',
        reason: 'unreadable',
      });
      expect(store.calls.some((call) => call.startsWith('remove'))).toBe(false);
    },
  );

  it('logs the outcome with IDs only, never the stored bytes', async () => {
    const store = fakeStore({ content: ['%PDF-SYNTHETIC-PASSPORT-000'] });
    await checkUpload(file, store.deps);
    const logged = store.lines.join('');
    expect(logged).toContain(QUARANTINE_KEY);
    expect(logged).not.toContain('SYNTHETIC-PASSPORT-000');
  });

  it('does not log the message of an error from the store', async () => {
    const store = fakeStore({ description: new Error('synthetic detail nobody should see') });
    await checkUpload(file, store.deps);
    expect(store.lines.join('')).not.toContain('synthetic detail');
  });
});
