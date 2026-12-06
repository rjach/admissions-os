import { describe, expect, it } from 'vitest';
import {
  detectFileType,
  judgeContent,
  judgeStoredFacts,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_PAGES,
  SNIFF_BYTES,
} from './upload-check';

function bytesOf(...parts: (string | number[])[]): Uint8Array {
  const chunks = parts.map((part) =>
    typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part),
  );
  return new Uint8Array(Buffer.concat(chunks));
}

/** An ISO media file header: a box size, then `ftyp`, then the major brand. */
function isoMediaHeader(brand: string): Uint8Array {
  return bytesOf([0x00, 0x00, 0x00, 0x18], 'ftyp', brand, [0x00, 0x00, 0x00, 0x00]);
}

describe('detectFileType', () => {
  it.each([
    ['a PDF', bytesOf('%PDF-1.7\n%synthetic'), 'pdf'],
    ['a JPEG', bytesOf([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'JFIF'), 'jpeg'],
    ['a PNG', bytesOf([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]), 'png'],
    ['a HEIC photo', isoMediaHeader('heic'), 'heic'],
    ['a HEIC photo with the heix brand', isoMediaHeader('heix'), 'heic'],
    ['a generic HEIF image', isoMediaHeader('mif1'), 'heic'],
  ])('recognises %s', (_label, prefix, expected) => {
    expect(detectFileType(prefix)).toBe(expected);
  });

  it.each([
    ['HTML', bytesOf('<!DOCTYPE html><html>')],
    ['HTML pretending to be a PDF after a newline', bytesOf('\n%PDF-1.7')],
    ['SVG', bytesOf('<svg xmlns="http://www.w3.org/2000/svg">')],
    ['XML', bytesOf('<?xml version="1.0"?>')],
    ['ZIP', bytesOf('PK', [0x03, 0x04, 0x14, 0x00])],
    ['a Windows executable', bytesOf('MZ', [0x90, 0x00, 0x03, 0x00])],
    ['GIF', bytesOf('GIF89a')],
    ['an MP4 video', isoMediaHeader('isom')],
    ['an AVIF image', isoMediaHeader('avif')],
    ['a truncated PNG signature', bytesOf([0x89], 'PNG')],
    ['plain text', bytesOf('SYNTHETIC-PASSPORT-000')],
    ['an empty file', new Uint8Array()],
  ])('refuses %s', (_label, prefix) => {
    expect(detectFileType(prefix)).toBeUndefined();
  });

  it('needs no more than the sniffed prefix', () => {
    expect(SNIFF_BYTES).toBeGreaterThanOrEqual(isoMediaHeader('heic').length);
  });
});

describe('judgeStoredFacts', () => {
  const cleanPdf = { bytes: 1000, format: 'pdf', pages: 3 };

  it('accepts a file within every limit', () => {
    expect(judgeStoredFacts(cleanPdf)).toBeUndefined();
  });

  it.each(['pdf', 'jpg', 'jpeg', 'png', 'heic', 'heif', 'PDF'])(
    'accepts the stored format %s',
    (format) => {
      expect(judgeStoredFacts({ ...cleanPdf, format })).toBeUndefined();
    },
  );

  it.each(['svg', 'html', 'zip', 'gif', 'mp4', ''])('refuses the stored format "%s"', (format) => {
    expect(judgeStoredFacts({ ...cleanPdf, format })).toBe('type');
  });

  it('accepts exactly the maximum size', () => {
    expect(judgeStoredFacts({ ...cleanPdf, bytes: MAX_UPLOAD_BYTES })).toBeUndefined();
  });

  it('refuses one byte over the maximum size', () => {
    expect(judgeStoredFacts({ ...cleanPdf, bytes: MAX_UPLOAD_BYTES + 1 })).toBe('size');
  });

  it('refuses an empty file', () => {
    expect(judgeStoredFacts({ ...cleanPdf, bytes: 0 })).toBe('unreadable');
  });

  it('accepts exactly the maximum page count', () => {
    expect(judgeStoredFacts({ ...cleanPdf, pages: MAX_UPLOAD_PAGES })).toBeUndefined();
  });

  it('refuses one page over the maximum', () => {
    expect(judgeStoredFacts({ ...cleanPdf, pages: MAX_UPLOAD_PAGES + 1 })).toBe('pages');
  });

  it('cannot judge a PDF whose page count the store did not report', () => {
    expect(judgeStoredFacts({ bytes: 1000, format: 'pdf' })).toBe('unreadable');
  });

  it('accepts a photo with no page count', () => {
    expect(judgeStoredFacts({ bytes: 1000, format: 'jpg' })).toBeUndefined();
  });

  it('applies the page limit to a multi-image photo too', () => {
    expect(judgeStoredFacts({ bytes: 1000, format: 'heic', pages: MAX_UPLOAD_PAGES + 1 })).toBe(
      'pages',
    );
  });
});

describe('judgeContent', () => {
  const pdfPrefix = bytesOf('%PDF-1.7\n');
  const pngPrefix = bytesOf([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]);

  it('accepts bytes that match the stored format', () => {
    expect(judgeContent(pdfPrefix, 'pdf')).toBeUndefined();
  });

  it('accepts a JPEG the store calls jpg', () => {
    expect(judgeContent(bytesOf([0xff, 0xd8, 0xff, 0xe1]), 'jpg')).toBeUndefined();
  });

  it('refuses bytes that are not an allowed type', () => {
    expect(judgeContent(bytesOf('<html>'), 'pdf')).toBe('type');
  });

  it('refuses an allowed type that disagrees with the stored format', () => {
    expect(judgeContent(pngPrefix, 'pdf')).toBe('type');
  });
});
