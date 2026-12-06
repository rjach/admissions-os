import type { PrismaClient } from '@prisma/client';
import { TenantScopeError } from './tenant-scope';

/**
 * The admin portal's database clients (docs/12-platform-admin.md, security control 3).
 *
 * The portal controls accounts and never opens student data. MongoDB has no
 * database roles fine enough for that, so the line is drawn here, the same way
 * the tenant client draws the tenant line: every call passes a guard before it
 * reaches the database.
 *
 * The guard is an allow-list of models and, per model, of operations. A model
 * that is not listed is refused, so a student model added later is out of
 * reach until someone lists it here on purpose, in a reviewed change.
 *
 * Two clients:
 *   - `AdminDb`, for admin route handlers: account, plan, flag and audit
 *     models. It cannot reach sessions, and it refuses any read, write or
 *     filter that names a credential field.
 *   - `AdminAuthDb`, for platform/admin-auth only: staff credentials and
 *     admin sessions. Route handlers never receive it.
 *
 * Read .claude/rules/multi-tenancy.md before changing this file.
 */

type Operations = ReadonlySet<string>;

const ops = (...names: string[]): Operations => new Set(names);

/** What admin route handlers may do, model by model. Anything else is refused. */
export const ADMIN_MODEL_OPERATIONS: Readonly<Record<string, Operations>> = {
  Organisation: ops('findUnique', 'findMany', 'count', 'create'),
  // Branch and membership rows are tenant data. The portal reads counts, branch
  // names for the tenant profile, and the owner's membership for the owner contact.
  Branch: ops('findMany', 'count', 'groupBy'),
  Membership: ops('findFirst', 'count', 'groupBy'),
  // Only the owner contact (name and email) is read. Never written here.
  User: ops('findUnique', 'findMany'),
  Subscription: ops('findFirst', 'findMany', 'create', 'update'),
  PlanChange: ops('findMany', 'create'),
  Plan: ops('findUnique', 'findMany', 'upsert'),
  FeatureFlag: ops('findFirst', 'findMany', 'upsert'),
  PlatformStaff: ops('findUnique', 'findFirst', 'findMany', 'count', 'update', 'updateMany'),
  // Append-only: create and read. No update or delete exists on any admin client.
  PlatformAuditEvent: ops('create', 'findMany'),
};

/** What platform/admin-auth may do: sign-in, two-factor, sessions, invites, lockout. */
export const ADMIN_AUTH_MODEL_OPERATIONS: Readonly<Record<string, Operations>> = {
  PlatformStaff: ops('findUnique', 'findFirst', 'count', 'create', 'update', 'updateMany'),
  PlatformSession: ops('findUnique', 'create', 'update', 'updateMany'),
  PlatformAuditEvent: ops('create'),
};

/**
 * Fields an admin route handler may never select, filter on or write. They are
 * reached only through platform/admin-auth.
 */
export const CREDENTIAL_FIELDS: Readonly<Record<string, ReadonlySet<string>>> = {
  PlatformStaff: new Set([
    'passwordHash',
    'totpSecretEncrypted',
    'totpEnrolmentSessionId',
    'lastTotpStep',
    'inviteTokenHash',
    'failedSignInCount',
    'lockedUntil',
  ]),
  User: new Set([
    'passwordHash',
    'totpSecretEncrypted',
    'totpEnrolmentSessionId',
    'lastTotpStep',
    'failedSignInCount',
    'lockedUntil',
  ]),
  Membership: new Set(['inviteTokenHash']),
};

// Without `select` these return every field of the row, credentials included.
const OPERATIONS_WITHOUT_ROWS = new Set(['count', 'groupBy', 'updateMany']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function namesCredential(value: unknown, credentials: ReadonlySet<string>): boolean {
  if (Array.isArray(value)) return value.some((item) => namesCredential(item, credentials));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(
    ([key, nested]) => credentials.has(key) || namesCredential(nested, credentials),
  );
}

function assertNoCredentials(model: string, operation: string, args: unknown): void {
  const credentials = CREDENTIAL_FIELDS[model];
  if (!credentials) return;
  const callArgs = isRecord(args) ? args : {};
  if (!OPERATIONS_WITHOUT_ROWS.has(operation) && !isRecord(callArgs.select)) {
    throw new TenantScopeError(`${model}.${operation} on the admin client must name its fields.`);
  }
  if ('include' in callArgs || 'omit' in callArgs) {
    throw new TenantScopeError(`${model}.${operation} on the admin client must use select only.`);
  }
  for (const part of ['select', 'where', 'data', 'create', 'update', 'by', 'orderBy']) {
    if (namesCredential(callArgs[part], credentials)) {
      throw new TenantScopeError(`${model}.${operation} names a credential field.`);
    }
  }
}

/**
 * Checks one call against an allow-list.
 *
 * @param allowed - The model and operation table for this client
 * @param model - Prisma model name; undefined for a raw command
 * @param operation - Prisma operation name
 * @throws TenantScopeError for a raw command, a model not listed, or an operation not listed for it
 */
export function assertAllowedOperation(
  allowed: Readonly<Record<string, Operations>>,
  model: string | undefined,
  operation: string,
): void {
  if (!model) {
    throw new TenantScopeError(`Raw command ${operation} is not allowed on the admin client.`);
  }
  const operations = allowed[model];
  if (!operations) {
    throw new TenantScopeError(`${model} is not reachable from the admin portal.`);
  }
  if (!operations.has(operation)) {
    throw new TenantScopeError(`${model}.${operation} is not allowed on the admin client.`);
  }
}

/**
 * The full check for the route handlers' client: allow-list, then credentials.
 *
 * @throws TenantScopeError as assertAllowedOperation, or when the call selects,
 *   filters on or writes a credential field, or reads rows without `select`
 */
export function assertAdminCall(model: string | undefined, operation: string, args: unknown): void {
  assertAllowedOperation(ADMIN_MODEL_OPERATIONS, model, operation);
  if (model) assertNoCredentials(model, operation, args);
}

/** @param base - The one PrismaClient, created in database.ts */
export function createAdminClient(base: PrismaClient) {
  return base.$extends({
    name: 'admin-allow-list',
    query: {
      async $allOperations({ model, operation, args, query }) {
        assertAdminCall(model, operation, args);
        const result: unknown = await query(args);
        return result;
      },
    },
  });
}

/** @param base - The one PrismaClient, created in database.ts */
export function createAdminAuthClient(base: PrismaClient) {
  return base.$extends({
    name: 'admin-auth-allow-list',
    query: {
      async $allOperations({ model, operation, args, query }) {
        assertAllowedOperation(ADMIN_AUTH_MODEL_OPERATIONS, model, operation);
        const result: unknown = await query(args);
        return result;
      },
    },
  });
}

/** Account, plan, flag and admin audit models, across tenants. What admin handlers receive. */
export type AdminDb = ReturnType<typeof createAdminClient>;

/** Admin credentials and sessions. Used only inside platform/admin-auth. */
export type AdminAuthDb = ReturnType<typeof createAdminAuthClient>;

/** The admin client inside a transaction. */
export type AdminTransaction = Parameters<Parameters<AdminDb['$transaction']>[0]>[0];
