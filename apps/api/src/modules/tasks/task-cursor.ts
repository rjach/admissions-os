import { ObjectIdSchema } from '@aos/shared';
import { AppError } from '../../platform/errors';

/**
 * Tasks are listed by due date, then ID. The cursor carries both, so the next
 * page starts exactly after the last row of this one: `<due ms>.<id>`.
 */
export interface TaskCursor {
  dueAt: Date;
  id: string;
}

const SEPARATOR = '.';
const DECIMAL = 10;

/** @returns The cursor for the page after the row */
export function encodeTaskCursor(row: TaskCursor): string {
  return `${row.dueAt.getTime().toString(DECIMAL)}${SEPARATOR}${row.id}`;
}

/**
 * Reads a cursor from a previous page.
 *
 * @throws AppError invalid_input for anything else, without echoing it
 */
export function decodeTaskCursor(cursor: string): TaskCursor {
  const [time = '', id = '', ...rest] = cursor.split(SEPARATOR);
  const milliseconds = Number.parseInt(time, DECIMAL);
  const valid =
    rest.length === 0 &&
    /^\d+$/.test(time) &&
    Number.isSafeInteger(milliseconds) &&
    ObjectIdSchema.safeParse(id).success;
  if (!valid) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
  return { dueAt: new Date(milliseconds), id };
}
