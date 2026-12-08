import { AppError } from '../../platform/errors';

/**
 * Cursors for lists ordered by a time, newest first, with the ID breaking
 * ties: `<milliseconds>_<id>`. Built only by the server from the last row of
 * a page; the client hands it back unchanged.
 */

const CURSOR_PATTERN = /^(\d{1,15})_([0-9a-f]{24})$/;

export interface TimeCursor {
  at: Date;
  id: string;
}

/**
 * @param at - The row's time
 * @param id - The row's ID
 * @returns The cursor for the page after this row
 */
export function encodeTimeCursor(at: Date, id: string): string {
  return `${String(at.getTime())}_${id}`;
}

/**
 * @param cursor - From a previous page, or undefined for the first
 * @param path - Where the cursor was in the request, for the error
 * @returns The position, or undefined for the first page
 * @throws AppError invalid_input when it is not a cursor this server made
 */
export function decodeTimeCursor(
  cursor: string | undefined,
  path = 'query.cursor',
): TimeCursor | undefined {
  if (cursor === undefined) return undefined;
  const match = CURSOR_PATTERN.exec(cursor);
  const millis = match?.[1];
  const id = match?.[2];
  if (millis === undefined || id === undefined) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path, message: 'Expected a cursor from a previous page' }],
    });
  }
  return { at: new Date(Number(millis)), id };
}
