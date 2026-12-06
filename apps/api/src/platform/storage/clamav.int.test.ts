import { Readable } from 'node:stream';
import { deflateSync } from 'node:zlib';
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

function streamOf(...parts: (string | Buffer)[]): Readable {
  return Readable.from(
    parts.map((part) => (Buffer.isBuffer(part) ? part : Buffer.from(part, 'latin1'))),
  );
}

const BYTES_PER_MEGABYTE = 1024 * 1024;
/** More than clamd's 20 MB file limit once inflated, about 25 kB as stored. */
const INFLATED_MEGABYTES = 25;

/**
 * A one-page synthetic PDF. clamd reads it by its objects, so no xref table is
 * needed, but it finds the trailer (and so `/Encrypt`) only after `startxref`.
 */
function syntheticPdf(
  content: Buffer,
  streamFilter: string,
  { trailerExtra = '', extraObjects = '' } = {},
): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
  ];
  const head = objects.map((body, index) => `${String(index + 1)} 0 obj\n${body}\nendobj\n`);
  return Buffer.concat([
    Buffer.from(
      `%PDF-1.7\n${head.join('')}4 0 obj\n<< /Length ${String(content.length)}${streamFilter} >>\nstream\n`,
      'latin1',
    ),
    content,
    Buffer.from(
      `\nendstream\nendobj\n${extraObjects}trailer\n<< /Size 6 /Root 1 0 R ${trailerExtra}>>\nstartxref\n0\n%%EOF\n`,
      'latin1',
    ),
  ]);
}

/** A PDF with the standard security handler: the body cannot be read, so it cannot be scanned. */
function encryptedPdf(): Buffer {
  const hash = 'ab'.repeat(32);
  const fileId = '01'.repeat(16);
  const encryptDictionary = `5 0 obj\n<< /Filter /Standard /V 1 /R 2 /O <${hash}> /U <${hash}> /P -4 >>\nendobj\n`;
  return syntheticPdf(Buffer.from('synthetic'), '', {
    trailerExtra: `/Encrypt 5 0 R /ID [<${fileId}> <${fileId}>] `,
    extraObjects: encryptDictionary,
  });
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

  it('flags an encrypted PDF, which it cannot scan', async () => {
    await expect(scanWithClamd(streamOf(encryptedPdf()), address)).resolves.toEqual({
      verdict: 'infected',
      signature: 'Heuristics.Encrypted.PDF',
    });
  });

  it('flags a PDF that unpacks past its file limit', async () => {
    const inflating = syntheticPdf(
      deflateSync(Buffer.alloc(INFLATED_MEGABYTES * BYTES_PER_MEGABYTE, ' ')),
      ' /Filter /FlateDecode',
    );
    await expect(scanWithClamd(streamOf(inflating), address)).resolves.toEqual({
      verdict: 'infected',
      signature: 'Heuristics.Limits.Exceeded.MaxFileSize',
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
