import { Readable } from 'node:stream';
import { describe, expect, inject, it } from 'vitest';
import { captureLogs } from '../../test/log-capture';
import { checkUpload } from './check-upload';
import { createScanner, scanWithClamd, type ClamdAddress } from './clamav';

const address: ClamdAddress = { host: inject('clamdHost'), port: inject('clamdPort') };

/**
 * The EICAR anti-virus test file: harmless, and flagged by every scanner by
 * design. Built from parts so no scanner flags this source file.
 */
const EICAR = [
  'X5O!P%@AP[4\\PZX54',
  '(P^)7CC)7}$',
  'EICAR-STANDARD-',
  'ANTIVIRUS-TEST-',
  'FILE!$H+H*',
].join('');

const CLEAN_PDF = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';

function streamOf(...parts: string[]): Readable {
  return Readable.from(parts.map((part) => Buffer.from(part, 'latin1')));
}

describe('clamd', () => {
  it('flags the EICAR test file', async () => {
    const verdict = await scanWithClamd(streamOf(EICAR), address);
    expect(verdict).toMatchObject({ verdict: 'infected' });
  });

  it('flags the EICAR test file sent in small chunks', async () => {
    const verdict = await scanWithClamd(streamOf(...(EICAR.match(/.{1,7}/g) ?? [])), address);
    expect(verdict).toMatchObject({ verdict: 'infected' });
  });

  it('passes a clean synthetic PDF', async () => {
    await expect(scanWithClamd(streamOf(CLEAN_PDF), address)).resolves.toEqual({
      verdict: 'clean',
    });
  });

  // EICAR only counts at the start of a file, so the stream is the bare test string.
  it('makes the upload check remove a file carrying the test signature', async () => {
    const { logger } = captureLogs();
    const removed: string[] = [];
    const quarantineKey = 'org/aaaaaaaaaaaaaaaaaaaaaaaa/quarantine/file-1';
    const outcome = await checkUpload(
      { orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa', storageKey: quarantineKey },
      {
        logger,
        scan: createScanner(address, logger),
        storage: {
          describe: () => Promise.resolve({ kind: 'image', bytes: 200, format: 'pdf', pages: 1 }),
          openReadStream: () => Promise.resolve(streamOf(EICAR)),
          release: () => Promise.reject(new Error('an infected file must not be released')),
          remove: (file) => {
            removed.push(file.storageKey);
            return Promise.resolve();
          },
        },
      },
    );
    expect(outcome).toEqual({ status: 'rejected', reason: 'malware' });
    expect(removed).toEqual([quarantineKey]);
  });
});
