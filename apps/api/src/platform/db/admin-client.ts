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
 *     models. Each model lists the fields a call may read, the fields it may
 *     filter, sort or group on, and the fields it may write. Every other field,
 *     credentials included, is refused, so a column added later is out of reach
 *     until someone lists it here on purpose. Every call argument outside
 *     ALLOWED_ARGUMENTS is refused too, so an aggregate or a `distinct` cannot
 *     read a field around the lists.
 *   - `AdminAuthDb`, for platform/admin-auth only: staff credentials and
 *     admin sessions. Route handlers never receive it.
 *
 * Read .claude/rules/multi-tenancy.md before changing this file.
 */

type Operations = ReadonlySet<string>;

interface ModelAccess {
  operations: Operations;
  /** Fields a call may return through `select`. */
  readable: ReadonlySet<string>;
  /** Fields a call may filter, sort, page, group or count on. */
  filterable: ReadonlySet<string>;
  /** Fields a create, update or upsert may set. */
  writable: ReadonlySet<string>;
}

const ops = (...names: string[]): Operations => new Set(names);
const fields = (...names: string[]): ReadonlySet<string> => new Set(names);
const NOTHING = fields();

/** What admin route handlers may do, model by model. Anything else is refused. */
export const ADMIN_MODEL_ACCESS: Readonly<Record<string, ModelAccess>> = {
  // `update` exists for suspend and restore, which write `status` by ID. The
  // writable list is per model, so an update could also set the fields create
  // sets; no admin service does.
  Organisation: {
    operations: ops('findUnique', 'findMany', 'count', 'create', 'update'),
    readable: fields('id', 'name', 'countryCode', 'status', 'createdAt'),
    filterable: fields('id', 'name'),
    writable: fields('name', 'slug', 'countryCode', 'status'),
  },
  // Branch and membership rows are tenant data. The portal reads counts, branch
  // names for the tenant profile, and the owner's membership for the owner contact.
  // `address` is the office's business address, printed as the buyer on our invoices.
  // `closedAt` filters to open offices, which a plan line is priced on.
  Branch: {
    operations: ops('findMany', 'count', 'groupBy'),
    readable: fields('id', 'name', 'address'),
    filterable: fields('id', 'orgId', 'closedAt'),
    writable: NOTHING,
  },
  // The buyer on our invoices: the legal name and the VAT number (PAN) the owner entered.
  OrganisationProfile: {
    operations: ops('findFirst'),
    readable: fields('legalName', 'vatNumber'),
    filterable: fields('orgId'),
    writable: NOTHING,
  },
  Membership: {
    operations: ops('findFirst', 'count', 'groupBy'),
    readable: fields('userId', 'displayName', 'status'),
    filterable: fields('orgId', 'role', 'status', 'createdAt'),
    writable: NOTHING,
  },
  // Only the owner contact's email is read, one person at a time, by ID. No
  // filter on email, so the portal cannot ask whether someone has an account.
  User: {
    operations: ops('findUnique'),
    readable: fields('email'),
    filterable: fields('id'),
    writable: NOTHING,
  },
  Subscription: {
    operations: ops('findFirst', 'findMany', 'create', 'update'),
    readable: fields(
      'id',
      'orgId',
      'planCode',
      'pendingPlanCode',
      'status',
      'effectiveFrom',
      'nextBillingDate',
      'customPriceMinorUnits',
      'customPriceEndsAt',
      'trialEndsAt',
      'pilotEndsAt',
    ),
    filterable: fields('id', 'orgId'),
    writable: fields(
      'orgId',
      'planCode',
      'pendingPlanCode',
      'status',
      'effectiveFrom',
      'nextBillingDate',
      'customPriceMinorUnits',
      'customPriceReason',
      'customPriceEndsAt',
      'trialEndsAt',
      'pilotEndsAt',
    ),
  },
  PlanChange: {
    operations: ops('findMany', 'create'),
    readable: fields(
      'id',
      'kind',
      'fromPlanCode',
      'toPlanCode',
      'effect',
      'effectiveFrom',
      'customPriceMinorUnits',
      'customPriceEndsAt',
      'pilotEndsAt',
      'reason',
      'changedByStaffId',
      'at',
    ),
    filterable: fields('id', 'orgId', 'kind', 'at'),
    writable: fields(
      'orgId',
      'kind',
      'fromPlanCode',
      'toPlanCode',
      'effect',
      'effectiveFrom',
      'customPriceMinorUnits',
      'customPriceEndsAt',
      'pilotEndsAt',
      'reason',
      'changedByStaffId',
    ),
  },
  Plan: {
    operations: ops('findUnique', 'findMany', 'upsert'),
    readable: fields(
      'id',
      'code',
      'name',
      'priceMinorUnits',
      'currency',
      'interval',
      'includedSeats',
      'includedFilesPerMonth',
      'sourceNote',
      'active',
    ),
    filterable: fields('code', 'active'),
    writable: fields(
      'code',
      'name',
      'priceMinorUnits',
      'currency',
      'interval',
      'includedSeats',
      'includedFilesPerMonth',
      'sourceNote',
      'active',
    ),
  },
  // Our invoice and credit note numbers per fiscal year (global). `update` takes the next number
  // inside the issuing transaction; `updateMany` retires the current year when finance starts a new one.
  PlatformInvoiceSeries: {
    operations: ops('findMany', 'create', 'update', 'updateMany'),
    readable: fields('id', 'kind', 'fiscalYearLabel', 'nextNumber', 'current'),
    filterable: fields('id', 'kind', 'fiscalYearLabel', 'current'),
    writable: fields('kind', 'fiscalYearLabel', 'nextNumber', 'current'),
  },
  // Our invoices to consultancies (NPR): billing data, allowed across tenants. No delete:
  // a draft is discarded, an issued invoice is corrected by a credit note.
  PlatformInvoice: {
    operations: ops('findUnique', 'findMany', 'create', 'update'),
    readable: fields(
      'id',
      'orgId',
      'status',
      'number',
      'fiscalYearLabel',
      'currency',
      'periodStart',
      'periodEnd',
      'lines',
      'subtotalMinor',
      'vatMinor',
      'totalMinor',
      'vatRateBasisPoints',
      'vatPackCode',
      'vatPackVersion',
      'seller',
      'buyer',
      'sellerBank',
      'dueOn',
      'receivedMinor',
      'creditedMinor',
      'paymentStatus',
      'draftedByStaffId',
      'draftedAt',
      'issuedByStaffId',
      'issuedAt',
      'discardedByStaffId',
      'discardedAt',
      'paidByStaffId',
      'paidAt',
    ),
    // paymentStatus: the admin invoice list's unpaid, part paid and paid filter. Already readable.
    filterable: fields('id', 'orgId', 'status', 'paymentStatus'),
    writable: fields(
      'orgId',
      'status',
      'number',
      'fiscalYearLabel',
      'currency',
      'periodStart',
      'periodEnd',
      'lines',
      'subtotalMinor',
      'vatMinor',
      'totalMinor',
      'vatRateBasisPoints',
      'vatPackCode',
      'vatPackVersion',
      'seller',
      'buyer',
      'sellerBank',
      'dueOn',
      'receivedMinor',
      'creditedMinor',
      'paymentStatus',
      'draftedByStaffId',
      'issuedByStaffId',
      'issuedAt',
      'discardedByStaffId',
      'discardedAt',
      'paidByStaffId',
      'paidAt',
    ),
  },
  // Append-only: a payment recorded in error is corrected by a credit note, never edited.
  PlatformPayment: {
    operations: ops('findMany', 'create'),
    readable: fields(
      'id',
      'orgId',
      'invoiceId',
      'amountMinor',
      'currency',
      'receivedOn',
      'bankReference',
      'bankName',
      'recordedByStaffId',
      'recordedAt',
    ),
    filterable: fields('id', 'orgId', 'invoiceId'),
    writable: fields(
      'orgId',
      'invoiceId',
      'amountMinor',
      'currency',
      'receivedOn',
      'bankReference',
      'bankName',
      'recordedByStaffId',
    ),
  },
  // Append-only, like the invoice it corrects.
  PlatformCreditNote: {
    operations: ops('findMany', 'create'),
    readable: fields(
      'id',
      'orgId',
      'invoiceId',
      'invoiceNumber',
      'number',
      'fiscalYearLabel',
      'reason',
      'currency',
      'subtotalMinor',
      'vatMinor',
      'totalMinor',
      'vatRateBasisPoints',
      'seller',
      'buyer',
      'issuedByStaffId',
      'issuedAt',
    ),
    filterable: fields('id', 'orgId', 'invoiceId'),
    writable: fields(
      'orgId',
      'invoiceId',
      'invoiceNumber',
      'number',
      'fiscalYearLabel',
      'reason',
      'currency',
      'subtotalMinor',
      'vatMinor',
      'totalMinor',
      'vatRateBasisPoints',
      'seller',
      'buyer',
      'issuedByStaffId',
    ),
  },
  FeatureFlag: {
    operations: ops('findFirst', 'findMany', 'upsert'),
    readable: fields('id', 'key', 'scope', 'targetOrganisationId', 'enabled', 'updatedAt'),
    // key_targetOrganisationId is the compound unique key an upsert finds a flag by.
    filterable: fields('id', 'key', 'targetOrganisationId', 'key_targetOrganisationId'),
    writable: fields('key', 'scope', 'targetOrganisationId', 'enabled', 'changedByStaffId'),
  },
  // Support sessions (docs/12-platform-admin.md). Our staff ask, see the answer and end
  // access early. Approving, denying and the deciding member are the organisation owner's,
  // through the tenant client: the admin client can neither write the decision nor read who made it.
  // `updateMany` so ending is conditional on the state the request is still in. `status` is
  // writable for create and end; a status of approved written here opens nothing, because a
  // support session also needs `accessEndsAt`, which only the owner's approval writes.
  SupportAccessRequest: {
    operations: ops('findFirst', 'findMany', 'create', 'updateMany'),
    readable: fields(
      'id',
      'orgId',
      'reason',
      'durationMinutes',
      'requestedByStaffId',
      'requestedAt',
      'status',
      'decidedAt',
      'accessEndsAt',
      'endedAt',
      'endedBy',
    ),
    filterable: fields('id', 'orgId', 'status', 'accessEndsAt'),
    writable: fields(
      'orgId',
      'reason',
      'durationMinutes',
      'requestedByStaffId',
      'status',
      'endedAt',
      'endedBy',
    ),
  },
  // Organisations' own export and deletion requests (docs/12-platform-admin.md, "Data
  // requests"): status and dates, read only in Release 1. Never the export file's key or size,
  // who asked or withdrew, or a failure code. A student's request (`DataRequest`) is student
  // data and is not listed.
  OrganisationDataRequest: {
    operations: ops('findMany'),
    readable: fields('id', 'orgId', 'kind', 'status', 'requestedAt', 'dueAt'),
    filterable: fields('id', 'orgId', 'kind', 'status'),
    writable: NOTHING,
  },
  // Read only. Credentials, lockout, invite state and every staff change stay in
  // platform/admin-auth, which writes the change and its audit event together.
  PlatformStaff: {
    operations: ops('findUnique', 'findFirst', 'findMany', 'count'),
    readable: fields('id', 'name', 'email', 'roles', 'status', 'totpEnabledAt', 'createdAt'),
    filterable: fields('id'),
    writable: NOTHING,
  },
  // Append-only: create and read. No update or delete exists on any admin client.
  // occurredAt is not writable, so an event cannot be back-dated.
  PlatformAuditEvent: {
    operations: ops('create', 'findMany'),
    readable: fields('id', 'staffId', 'action', 'targetType', 'targetId', 'reason', 'occurredAt'),
    filterable: fields('id', 'staffId', 'action', 'targetType', 'targetId'),
    writable: fields('staffId', 'action', 'targetType', 'targetId', 'reason', 'requestId'),
  },
  // Platform outbox rows carry no clear message fields. The encrypted payload can be created
  // and updated by notification code but is never readable through the admin route client.
  PlatformEmailOutbox: {
    operations: ops('findFirst', 'create', 'updateMany'),
    readable: fields('id', 'deliveryKey', 'providerEmailId', 'status'),
    filterable: fields('id', 'deliveryKey', 'providerEmailId', 'status', 'claimId'),
    writable: fields(
      'payloadSealed',
      'deliveryKey',
      'providerEmailId',
      'status',
      'claimId',
      'claimedUntil',
      'attempts',
      'nextAttemptAt',
      'lastFailureCode',
    ),
  },
  // Cross-tenant delivery reconciliation reads and updates only metadata. The sealed payload
  // remains inaccessible through this client.
  EmailOutbox: {
    operations: ops('findFirst', 'updateMany'),
    readable: fields('id', 'orgId', 'providerEmailId', 'status'),
    filterable: fields('id', 'orgId', 'providerEmailId', 'status'),
    writable: fields('status', 'claimId', 'claimedUntil', 'lastFailureCode'),
  },
  // Append-only, allowlisted receipt IDs and statuses only; never retain raw webhook bodies.
  ResendWebhookReceipt: {
    operations: ops('findUnique', 'create'),
    readable: fields('id', 'providerEventId', 'providerEmailId', 'eventType', 'receivedAt'),
    filterable: fields('id', 'providerEventId'),
    writable: fields('providerEventId', 'providerEmailId', 'eventType'),
  },
};

/** The operations each model allows on the handlers' client. */
export const ADMIN_MODEL_OPERATIONS: Readonly<Record<string, Operations>> = Object.fromEntries(
  Object.entries(ADMIN_MODEL_ACCESS).map(([model, access]) => [model, access.operations]),
);

/** What platform/admin-auth may do: sign-in, two-factor, sessions, invites, lockout. */
export const ADMIN_AUTH_MODEL_OPERATIONS: Readonly<Record<string, Operations>> = {
  PlatformStaff: ops(
    'findUnique',
    'findFirst',
    'findMany',
    'count',
    'create',
    'update',
    'updateMany',
  ),
  PlatformSession: ops('findUnique', 'create', 'update', 'updateMany'),
  PlatformAuditEvent: ops('create'),
  PlatformEmailOutbox: ops('create'),
};

/** The background sender alone may read sealed platform email payloads. */
const EMAIL_OUTBOX_ACCESS: Readonly<Record<string, ModelAccess>> = {
  Organisation: {
    operations: ops('findMany'),
    readable: fields('id'),
    filterable: fields('status', 'id'),
    writable: NOTHING,
  },
  PlatformEmailOutbox: {
    operations: ops('findUnique', 'findMany', 'count', 'updateMany', 'deleteMany'),
    readable: fields('id', 'status', 'payloadSealed', 'attempts', 'claimId'),
    filterable: fields('id', 'status', 'nextAttemptAt', 'claimedUntil', 'updatedAt', 'createdAt'),
    writable: fields(
      'status',
      'claimId',
      'claimedUntil',
      'attempts',
      'nextAttemptAt',
      'providerEmailId',
      'lastFailureCode',
    ),
  },
  ResendWebhookReceipt: {
    operations: ops('deleteMany'),
    readable: NOTHING,
    filterable: fields('receivedAt'),
    writable: NOTHING,
  },
};

const EMAIL_OUTBOX_MODEL_OPERATIONS: Readonly<Record<string, Operations>> = Object.fromEntries(
  Object.entries(EMAIL_OUTBOX_ACCESS).map(([model, access]) => [model, access.operations]),
);

// `create` and `update` are an upsert's two halves. Aggregates (_min, _max, _sum,
// _avg), having, distinct, include, omit and skip are not used and are refused.
const ALLOWED_ARGUMENTS = new Set([
  'where',
  'select',
  'data',
  'create',
  'update',
  'orderBy',
  'take',
  'cursor',
  'by',
  '_count',
]);
const LOGICAL_OPERATORS = new Set(['AND', 'OR', 'NOT']);
const COUNT_ALL = '_all';
// These return counts or a number of rows changed, never rows, so they need no select.
const OPERATIONS_WITHOUT_ROWS = new Set(['count', 'groupBy', 'updateMany', 'deleteMany']);
const WRITE_ARGUMENTS = ['data', 'create', 'update'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refuse(model: string, operation: string, reason: string): never {
  throw new TenantScopeError(`${model}.${operation} on the admin client refused: ${reason}.`);
}

/** Checks the keys of an object, or of each object in an array, against a list. */
function assertKeysIn(
  call: { model: string; operation: string },
  value: unknown,
  allowed: ReadonlySet<string>,
  part: string,
): void {
  if (Array.isArray(value)) {
    for (const item of value) assertKeysIn(call, item, allowed, part);
    return;
  }
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) refuse(call.model, call.operation, `the ${part} names ${key}`);
  }
}

/** `select` names fields with `true` only: a nested select would reach another model. */
function assertSelect(
  call: { model: string; operation: string },
  access: ModelAccess,
  select: unknown,
): void {
  if (!isRecord(select)) refuse(call.model, call.operation, 'it must name its fields with select');
  for (const [key, value] of Object.entries(select)) {
    if (!access.readable.has(key) || value !== true) {
      refuse(call.model, call.operation, `the select names ${key}`);
    }
  }
}

/** Walks a filter: logical operators nest, every other key is a field that must be filterable. */
function assertFilter(
  call: { model: string; operation: string },
  access: ModelAccess,
  where: unknown,
): void {
  if (Array.isArray(where)) {
    for (const item of where) assertFilter(call, access, item);
    return;
  }
  if (!isRecord(where)) return;
  for (const [key, nested] of Object.entries(where)) {
    if (LOGICAL_OPERATORS.has(key)) assertFilter(call, access, nested);
    else if (!access.filterable.has(key))
      refuse(call.model, call.operation, `the filter names ${key}`);
  }
}

/** `by` is a list of field names: each one must be filterable. */
function assertGrouping(
  call: { model: string; operation: string },
  access: ModelAccess,
  by: unknown,
): void {
  if (by === undefined) return;
  const names: unknown[] = Array.isArray(by) ? by : [by];
  for (const name of names) {
    if (typeof name !== 'string' || !access.filterable.has(name)) {
      refuse(call.model, call.operation, `the grouping names ${String(name)}`);
    }
  }
}

function assertCount(
  call: { model: string; operation: string },
  access: ModelAccess,
  count: unknown,
): void {
  if (count === undefined || count === true) return;
  const allowed = new Set([COUNT_ALL, ...access.filterable]);
  if (!isRecord(count)) refuse(call.model, call.operation, 'the count is not a list of fields');
  assertKeysIn(call, count, allowed, 'count');
}

function assertModelCall(
  model: string,
  operation: string,
  args: unknown,
  access = ADMIN_MODEL_ACCESS[model],
): void {
  if (!access) return;
  const call = { model, operation };
  const callArgs = isRecord(args) ? args : {};
  for (const key of Object.keys(callArgs)) {
    if (!ALLOWED_ARGUMENTS.has(key)) refuse(model, operation, `the argument ${key} is not allowed`);
  }
  if (OPERATIONS_WITHOUT_ROWS.has(operation)) {
    if ('select' in callArgs) refuse(model, operation, 'a count or a bulk change takes no select');
  } else {
    assertSelect(call, access, callArgs.select);
  }
  assertFilter(call, access, callArgs.where);
  assertKeysIn(call, callArgs.orderBy, access.filterable, 'order');
  assertKeysIn(call, callArgs.cursor, access.filterable, 'cursor');
  assertGrouping(call, access, callArgs.by);
  assertCount(call, access, callArgs._count);
  for (const part of WRITE_ARGUMENTS) {
    assertKeysIn(call, callArgs[part], access.writable, part);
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
 * The full check for the route handlers' client: the model and operation,
 * then every argument and every field the call names.
 *
 * @throws TenantScopeError as assertAllowedOperation, or for an argument not
 *   in ALLOWED_ARGUMENTS, a row read without `select`, or any field the model
 *   does not list for that use
 */
export function assertAdminCall(model: string | undefined, operation: string, args: unknown): void {
  assertAllowedOperation(ADMIN_MODEL_OPERATIONS, model, operation);
  if (model) assertModelCall(model, operation, args);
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

/** @param base - The one PrismaClient, created in database.ts */
export function createEmailOutboxClient(base: PrismaClient) {
  return base.$extends({
    name: 'email-outbox-worker-allow-list',
    query: {
      async $allOperations({ model, operation, args, query }) {
        assertAllowedOperation(EMAIL_OUTBOX_MODEL_OPERATIONS, model, operation);
        if (model) assertModelCall(model, operation, args, EMAIL_OUTBOX_ACCESS[model]);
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

/** Background email worker client. Route handlers never receive this client. */
export type EmailOutboxDb = ReturnType<typeof createEmailOutboxClient>;

/** The admin auth client inside a transaction. Used only inside platform/admin-auth. */
export type AdminAuthTransaction = Parameters<Parameters<AdminAuthDb['$transaction']>[0]>[0];

/** The admin client inside a transaction. */
export type AdminTransaction = Parameters<Parameters<AdminDb['$transaction']>[0]>[0];
