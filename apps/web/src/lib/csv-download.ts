/*
  Saves a CSV the API returned in its JSON answer as a file on the device.
  The API names the file with dates and IDs only, never personal data; the
  name is checked again here, so nothing else reaches the device's file list.
*/

const CSV_TYPE = 'text/csv;charset=utf-8';
/** Letters, digits, dot, dash and underscore, ending in .csv. */
const SAFE_FILE_NAME = /^[A-Za-z0-9._-]{1,120}\.csv$/;
const FALLBACK_FILE_NAME = 'export.csv';
/** A UTF-8 byte order mark, so spreadsheet programs read Nepali names correctly. */
const BYTE_ORDER_MARK = '\uFEFF';

export interface CsvFile {
  fileName: string;
  csv: string;
}

/** @returns the API's file name when it is plain, or a neutral one */
export function safeCsvFileName(fileName: string): string {
  return SAFE_FILE_NAME.test(fileName) ? fileName : FALLBACK_FILE_NAME;
}

/**
 * Hands the CSV to the browser as a download. The object URL is released
 * straight after the click, so nothing stays in memory.
 *
 * @param file - The file name and text from the API
 * @param documentRef - The page's document; tests pass their own
 */
export function saveCsv(file: CsvFile, documentRef: Document = document): void {
  const blob = new Blob([BYTE_ORDER_MARK, file.csv], { type: CSV_TYPE });
  const url = URL.createObjectURL(blob);
  const link = documentRef.createElement('a');
  link.href = url;
  link.download = safeCsvFileName(file.fileName);
  link.rel = 'noopener';
  documentRef.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
