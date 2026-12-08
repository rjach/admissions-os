/**
 * A small CSV writer (RFC 4180, CRLF lines), written here rather than added as
 * a package (`.claude/rules/dependencies.md`).
 *
 * Spreadsheet formula injection: a text cell that starts with `=`, `+`, `-`,
 * `@`, a tab or a carriage return is read as a formula by Excel and its kin,
 * so it is prefixed with a single quote and shown as text. Numbers we produce
 * ourselves are written as they are.
 */

/** A cell: text from a record, a whole number, or nothing. */
export type CsvCell = string | number | null;

const FORMULA_STARTS = new Set(['=', '+', '-', '@', '\t', '\r']);
const NEEDS_QUOTES = /[",\r\n]/;
const LINE_END = '\r\n';
/** So spreadsheet programs read the file as UTF-8 (Nepali names). */
const BYTE_ORDER_MARK = '﻿';

/**
 * One cell, escaped.
 *
 * @param cell - The value
 * @returns The cell as it appears in the file
 */
export function csvCell(cell: CsvCell): string {
  if (cell === null) return '';
  if (typeof cell === 'number') return String(cell);
  const safe = FORMULA_STARTS.has(cell.charAt(0)) ? `'${cell}` : cell;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * A whole file from rows of cells. An empty row is a blank line.
 *
 * @param rows - Header rows first
 * @returns The file's text, starting with a byte order mark
 */
export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  return BYTE_ORDER_MARK + rows.map((row) => row.map(csvCell).join(',')).join(LINE_END) + LINE_END;
}

/**
 * An amount in minor units as a decimal in its currency's own minor digits,
 * `123456` NPR as `1234.56`. Integer arithmetic only.
 *
 * @param amountMinor - Whole minor units, not negative
 * @param currency - ISO 4217 code
 */
export function formatMinorAmount(amountMinor: number, currency: string): string {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  if (digits === 0) return String(amountMinor);
  const text = String(amountMinor).padStart(digits + 1, '0');
  return `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}
