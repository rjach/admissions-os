import { ObjectIdSchema } from '@aos/shared';
import { AppError } from '../../platform/errors';

/**
 * A number's templates are listed by name, then ID. The cursor carries both,
 * so the next page starts exactly after the last row of this one, even when a
 * sync has removed that row since: `<base64url name>.<id>`. Built only by the
 * server; the client hands it back unchanged.
 */
export interface TemplateCursor {
  name: string;
  id: string;
}

const SEPARATOR = '.';
const NAME_ENCODING = 'base64url';

/** @returns The cursor for the page after this row */
export function encodeTemplateCursor(row: TemplateCursor): string {
  return `${Buffer.from(row.name, 'utf8').toString(NAME_ENCODING)}${SEPARATOR}${row.id}`;
}

/**
 * Reads a cursor from a previous page.
 *
 * @param cursor - From a previous page, or undefined for the first
 * @returns The position, or undefined for the first page
 * @throws AppError invalid_input for anything this server did not make, without echoing it
 */
export function decodeTemplateCursor(cursor: string | undefined): TemplateCursor | undefined {
  if (cursor === undefined) return undefined;
  const [encodedName = '', id = '', ...rest] = cursor.split(SEPARATOR);
  const name = Buffer.from(encodedName, NAME_ENCODING).toString('utf8');
  // Re-encoding must give the same text: Node's decoder skips characters it does not know.
  const valid =
    rest.length === 0 &&
    name.length > 0 &&
    Buffer.from(name, 'utf8').toString(NAME_ENCODING) === encodedName &&
    ObjectIdSchema.safeParse(id).success;
  if (!valid) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
  return { name, id };
}
