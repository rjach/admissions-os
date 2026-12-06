import { TenantScopeError } from './tenant-scope';

/**
 * The directory: the narrow view of global models that route handlers get.
 * Handlers may look up people by email, add an organisation to a person, and
 * read organisation names. They may never reach sessions or credentials
 * (password hashes, TOTP secrets, lockout state): only platform/auth holds
 * the full global client.
 *
 * Every call names its fields with `select`, so a new secret column added to
 * a model is unreadable here until it is listed below on purpose.
 */

interface ModelAccess {
  operations: ReadonlySet<string>;
  /** Fields a call may select or filter on. */
  readable: ReadonlySet<string>;
  /** Fields a call may write. */
  writable: ReadonlySet<string>;
}

const READ_OPERATIONS = ['findUnique', 'findFirst', 'findMany'];
const LOGICAL_OPERATORS = new Set(['AND', 'OR', 'NOT']);
const ALLOWED_ARGUMENTS = new Set(['where', 'select', 'data', 'orderBy', 'take', 'cursor']);

const ACCESS: Record<string, ModelAccess> = {
  Organisation: {
    operations: new Set(READ_OPERATIONS),
    readable: new Set(['id', 'name', 'status']),
    writable: new Set(),
  },
  User: {
    operations: new Set([...READ_OPERATIONS, 'create', 'update']),
    readable: new Set(['id', 'email', 'membershipOrgIds']),
    writable: new Set(['email', 'membershipOrgIds', 'createdByOrgId']),
  },
};

export const DIRECTORY_MODELS: ReadonlySet<string> = new Set(Object.keys(ACCESS));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refuse(model: string, reason: string): never {
  throw new TenantScopeError(`Directory call on ${model} refused: ${reason}.`);
}

function assertFieldsIn(
  model: string,
  value: unknown,
  allowed: ReadonlySet<string>,
  part: string,
): void {
  if (Array.isArray(value)) {
    for (const item of value) assertFieldsIn(model, item, allowed, part);
    return;
  }
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) refuse(model, `${part} names ${key}`);
  }
}

/** Walks a filter: logical operators nest, every other key is a field that must be readable. */
function assertFilterReadable(model: string, where: unknown, readable: ReadonlySet<string>): void {
  if (Array.isArray(where)) {
    for (const item of where) assertFilterReadable(model, item, readable);
    return;
  }
  if (!isRecord(where)) return;
  for (const [key, nested] of Object.entries(where)) {
    if (LOGICAL_OPERATORS.has(key)) assertFilterReadable(model, nested, readable);
    else if (!readable.has(key)) refuse(model, `the filter names ${key}`);
  }
}

/**
 * Checks one call on the directory client.
 *
 * @param model - Prisma model name
 * @param operation - Prisma operation name
 * @param args - The caller's arguments
 * @throws TenantScopeError for a model or operation not in the directory, a
 *   missing select, or any field outside the lists above
 */
export function assertDirectoryCall(
  model: string,
  operation: string,
  args: Record<string, unknown> | undefined,
): void {
  const access = ACCESS[model];
  if (!access) refuse(model, 'the model is not in the directory');
  if (!access.operations.has(operation)) refuse(model, `${operation} is not allowed`);
  const call = args ?? {};
  for (const key of Object.keys(call)) {
    if (!ALLOWED_ARGUMENTS.has(key)) refuse(model, `the argument ${key} is not allowed`);
  }
  if (!isRecord(call.select)) refuse(model, 'every call must name its fields with select');
  assertFieldsIn(model, call.select, access.readable, 'the select');
  assertFieldsIn(model, call.orderBy, access.readable, 'the order');
  // Prisma accepts any filter field beside the unique one in a cursor.
  assertFieldsIn(model, call.cursor, access.readable, 'the cursor');
  assertFilterReadable(model, call.where, access.readable);
  assertFieldsIn(model, call.data, access.writable, 'the data');
}
