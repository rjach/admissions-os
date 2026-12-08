import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeCsvFileName, saveCsv } from './csv-download';

const OBJECT_URL = 'blob:synthetic-0';

function stubObjectUrls() {
  const created: Blob[] = [];
  const revoked: string[] = [];
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: (blob: Blob) => {
      created.push(blob);
      return OBJECT_URL;
    },
    revokeObjectURL: (url: string) => revoked.push(url),
  });
  return { created, revoked };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('saveCsv', () => {
  it('downloads the CSV under the API’s file name and releases the object URL', async () => {
    const urls = stubObjectUrls();
    const clicked: { download: string; href: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ download: this.download, href: this.href });
    });

    saveCsv({ fileName: 'fee-ledger-2026-07-17-2026-10-17.csv', csv: 'a,b\n1,2\n' });

    expect(clicked).toEqual([
      { download: 'fee-ledger-2026-07-17-2026-10-17.csv', href: OBJECT_URL },
    ]);
    expect(urls.revoked).toEqual([OBJECT_URL]);
    expect(document.querySelector('a[download]')).toBeNull();
    const bytes = new Uint8Array((await urls.created[0]?.arrayBuffer()) ?? new ArrayBuffer(0));
    // A UTF-8 byte order mark, then the CSV as the API sent it.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe('a,b\n1,2\n');
    expect(urls.created[0]?.type).toBe('text/csv;charset=utf-8');
  });

  it('releases the object URL even when the click fails', () => {
    const urls = stubObjectUrls();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => saveCsv({ fileName: 'x.csv', csv: '' })).toThrow('blocked');
    expect(urls.revoked).toEqual([OBJECT_URL]);
  });
});

describe('safeCsvFileName', () => {
  it.each([
    ['audit-log-start-now.csv', 'audit-log-start-now.csv'],
    ['quarterly-report-2026-07-17-2026-10-17.csv', 'quarterly-report-2026-07-17-2026-10-17.csv'],
    ['Synthetic Student.csv', 'export.csv'],
    ['../escape.csv', 'export.csv'],
    ['report.exe', 'export.csv'],
    ['', 'export.csv'],
  ])('names %j as %j', (given, expected) => {
    expect(safeCsvFileName(given)).toBe(expected);
  });
});
