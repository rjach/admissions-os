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
 *
 * Writes are limited to the organisation in the request context: a person
 * may be created by it, or have it added to their list. Nothing else about a
 * person can change here, because sign-in is by email and one consultancy
 * must never be able to move or drop another's staff.
 */

type WriteCheck = (data: Record<string, unknown>, actorOrgId: string) => void;

interface ModelAccess {
  operations: ReadonlySet<string>;
  /** Fields a call may select, sort or filter on. */
  readable: ReadonlySet<string>;
  /** The only data each write operation may carry. */
  writes: Readonly<Record<string, WriteCheck>>;
}

const READ_OPERATIONS = ['findUnique', 'findFirst', 'findMany'];
const LOGICAL_OPERATORS = new Set(['AND', 'OR', 'NOT']);
const ALLOWED_ARGUMENTS = new Set(['where', 'select', 'data', 'orderBy', 'take', 'cursor']);
const USER = 'User';

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  return present.length === keys.length && keys.every((key) => key in value);
}

/** A new person: an email, created by the actor's organisation and a member of it only. */
function assertNewPerson(data: Record<string, unknown>, actorOrgId: string): void {
  const valid =
    hasExactKeys(data, ['email', 'membershipOrgIds', 'createdByOrgId']) &&
    typeof data.email === 'string' &&
    data.createdByOrgId === actorOrgId &&
    Array.isArray(data.membershipOrgIds) &&
    data.membershipOrgIds.length === 1 &&
    data.membershipOrgIds[0] === actorOrgId;
  if (!valid) {
    refuse(USER, 'a new person is created by, and a member of, the organisation in context only');
  }
}

/** The only change to an existing person: `{ membershipOrgIds: { push: <actor org> } }`. */
function assertJoinOfActorOrg(data: Record<string, unknown>, actorOrgId: string): void {
  const change = data.membershipOrgIds;
  const valid =
    hasExactKeys(data, ['membershipOrgIds']) &&
    isRecord(change) &&
    hasExactKeys(change, ['push']) &&
    change.push === actorOrgId;
  if (!valid) refuse(USER, 'an update may only add the organisation in context');
}

const ACCESS: Record<string, ModelAccess> = {
  Organisation: {
    operations: new Set(READ_OPERATIONS),
    readable: new Set(['id', 'name', 'status']),
    writes: {},
  },
  User: {
    operations: new Set([...READ_OPERATIONS, 'create', 'update']),
    readable: new Set(['id', 'email', 'membershipOrgIds']),
    writes: { create: assertNewPerson, update: assertJoinOfActorOrg },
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

function assertWrite(
  model: string,
  check: WriteCheck | undefined,
  data: unknown,
  actorOrgId: string | undefined,
): void {
  if (!check) {
    if (data !== undefined) refuse(model, 'a read carries no data');
    return;
  }
  if (!actorOrgId) refuse(model, 'a write needs an organisation in the request context');
  if (!isRecord(data)) refuse(model, 'a write needs data');
  check(data, actorOrgId);
}

/**
 * Checks one call on the directory client.
 *
 * @param model - Prisma model name
 * @param operation - Prisma operation name
 * @param args - The caller's arguments
 * @param actorOrgId - The organisation in the request context, if any. Writes need one
 * @throws TenantScopeError for a model or operation not in the directory, a
 *   missing select, any field outside the lists above, or a write that is not
 *   exactly one the model allows for the organisation in context
 */
export function assertDirectoryCall(
  model: string,
  operation: string,
  args: Record<string, unknown> | undefined,
  actorOrgId: string | undefined,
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
  assertWrite(model, access.writes[operation], call.data, actorOrgId);
}
