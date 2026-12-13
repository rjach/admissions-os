/**
 * Tenant scoping for database calls.
 *
 * MongoDB has no row-level security, so this module is the isolation boundary:
 * every query on tenant data is rewritten here to include the organisation,
 * and every result is checked on the way out. It is pure (no database, no
 * framework) so that it can be tested exhaustively.
 *
 * Read .claude/rules/multi-tenancy.md before changing anything in this file.
 */

export const TENANT_FIELD = 'orgId';

/** Models that hold no tenant data. Everything else must carry `orgId`. */
export const GLOBAL_MODELS: ReadonlySet<string> = new Set([
  'Organisation',
  'User',
  'Session',
  // The admin portal's own records. Platform data about tenants, never tenant data,
  // and reachable only through the admin client (admin-client.ts). Founder approval: see unit 8 report.
  'PlatformStaff',
  'PlatformSession',
  'PlatformAuditEvent',
  'Plan',
  'FeatureFlag',
  // Our own invoice and credit note number series per fiscal year: a counter, no tenant data.
  // Founder approval, 10 December 2026 (.rstack/plans/release-1.md, area 11).
  'PlatformInvoiceSeries',
  // Platform notification queue and provider receipt IDs contain no clear message payload.
  // Area 12 completion: these models are accessed only by the constrained admin client.
  'PlatformEmailOutbox',
  'ResendWebhookReceipt',
]);

export class TenantScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantScopeError';
  }
}

type QueryArgs = Record<string, unknown>;

// `where` on these must keep its unique field at the top level, so the organisation is added beside it.
const UNIQUE_WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'update',
  'delete',
  'upsert',
]);

// `where` on these is a general filter, so the caller's filter is wrapped: `AND [theirs, organisation]`.
const FILTER_OPERATIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'updateMany',
  'deleteMany',
]);

const CREATE_OPERATIONS = new Set(['create', 'createMany']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Refuses any `orgId` in the input that is not the current organisation. This
 * walks nested writes too, so a nested create cannot plant a row in another tenant.
 */
function assertNoForeignOrg(value: unknown, orgId: string, model: string): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoForeignOrg(item, orgId, model);
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, nested] of Object.entries(value)) {
    if (key === TENANT_FIELD && typeof nested === 'string' && nested !== orgId) {
      throw new TenantScopeError(`A query on ${model} names a different organisation.`);
    }
    assertNoForeignOrg(nested, orgId, model);
  }
}

function withOrgOnCreate(data: unknown, orgId: string): unknown {
  if (Array.isArray(data)) return data.map((row: unknown) => withOrgOnCreate(row, orgId));
  if (!isRecord(data)) return data;
  return { ...data, [TENANT_FIELD]: orgId };
}

function assertOrgNotReassigned(data: unknown, model: string): void {
  if (isRecord(data) && TENANT_FIELD in data) {
    throw new TenantScopeError(`A row in ${model} cannot be moved to another organisation.`);
  }
}

/**
 * Rewrites the arguments of one database call so it can only touch the given
 * organisation's rows.
 *
 * @param model - Prisma model name
 * @param operation - Prisma operation name, for example `findMany`
 * @param args - The caller's arguments
 * @param orgId - The current organisation, from the request context
 * @returns New arguments with the organisation applied
 * @throws TenantScopeError for a global model, an unknown or raw operation, or input naming another organisation
 */
export function scopeToTenant(
  model: string,
  operation: string,
  args: QueryArgs | undefined,
  orgId: string,
): QueryArgs {
  if (GLOBAL_MODELS.has(model)) {
    throw new TenantScopeError(`${model} is a global model. Use globalDb for it.`);
  }

  const isKnown =
    UNIQUE_WHERE_OPERATIONS.has(operation) ||
    FILTER_OPERATIONS.has(operation) ||
    CREATE_OPERATIONS.has(operation);
  if (!isKnown) {
    // Raw commands and anything Prisma adds later are refused until reviewed here.
    throw new TenantScopeError(`Operation ${operation} on ${model} is not allowed on tenant data.`);
  }

  const scoped: QueryArgs = { ...args };
  assertNoForeignOrg(scoped, orgId, model);

  if (UNIQUE_WHERE_OPERATIONS.has(operation)) {
    scoped.where = { ...(isRecord(scoped.where) ? scoped.where : {}), [TENANT_FIELD]: orgId };
  }
  if (FILTER_OPERATIONS.has(operation)) {
    scoped.where = { AND: [isRecord(scoped.where) ? scoped.where : {}, { [TENANT_FIELD]: orgId }] };
  }
  if (operation === 'create' || operation === 'createMany') {
    scoped.data = withOrgOnCreate(scoped.data, orgId);
  }
  if (operation === 'upsert') {
    scoped.create = withOrgOnCreate(scoped.create, orgId);
    assertOrgNotReassigned(scoped.update, model);
  }
  if (operation === 'update' || operation === 'updateMany') {
    assertOrgNotReassigned(scoped.data, model);
  }
  return scoped;
}

/**
 * Checks that nothing in a result belongs to another organisation, including
 * rows pulled in through `include`. A second line of defence: if scoping is
 * ever wrong, the request fails instead of leaking a row.
 *
 * @throws TenantScopeError when a row from another organisation is found
 */
export function assertResultInTenant(result: unknown, orgId: string, model: string): void {
  if (Array.isArray(result)) {
    for (const row of result) assertResultInTenant(row, orgId, model);
    return;
  }
  if (!isRecord(result) || result instanceof Date) return;
  const owner = result[TENANT_FIELD];
  if (typeof owner === 'string' && owner !== orgId) {
    throw new TenantScopeError(`A query on ${model} returned a row from another organisation.`);
  }
  for (const nested of Object.values(result)) assertResultInTenant(nested, orgId, model);
}

/**
 * Admin credentials, sessions and the admin audit log. Global, but reached only
 * through the admin clients (admin-client.ts), never the global client that
 * customer sign-in code holds.
 */
const ADMIN_ONLY_MODELS: ReadonlySet<string> = new Set([
  'PlatformStaff',
  'PlatformSession',
  'PlatformAuditEvent',
  'PlatformEmailOutbox',
  'ResendWebhookReceipt',
]);

/**
 * Guards the global client: it may touch only models that hold no tenant data,
 * and none of the admin portal's own records.
 *
 * @throws TenantScopeError when the model is tenant data or admin-only
 */
export function assertGlobalModel(model: string): void {
  if (ADMIN_ONLY_MODELS.has(model)) {
    throw new TenantScopeError(`${model} is reached only through the admin clients.`);
  }
  if (!GLOBAL_MODELS.has(model)) {
    throw new TenantScopeError(`${model} holds tenant data. Use the tenant client for it.`);
  }
}
