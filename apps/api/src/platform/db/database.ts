import { PrismaClient } from '@prisma/client';
import { currentContext, requireOrgId } from '../context';
import { assertDirectoryCall } from './directory-scope';
import {
  createAdminAuthClient,
  createAdminClient,
  createEmailOutboxClient,
  type AdminAuthDb,
  type AdminDb,
  type EmailOutboxDb,
} from './admin-client';
import {
  assertGlobalModel,
  assertResultInTenant,
  scopeToTenant,
  TenantScopeError,
} from './tenant-scope';

/**
 * The only file that creates a database client. Nothing else may import
 * PrismaClient (ESLint enforces this), so every query in the application goes
 * through one of the two guarded clients below.
 */

function createTenantClient(base: PrismaClient) {
  return base.$extends({
    name: 'tenant-scope',
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (!model) {
          // Raw commands have no model, so they cannot be scoped to an organisation.
          throw new TenantScopeError(`Raw command ${operation} is not allowed on tenant data.`);
        }
        const orgId = requireOrgId(`${model}.${operation}`);
        const scopedArgs = scopeToTenant(model, operation, args as Record<string, unknown>, orgId);
        const result: unknown = await query(scopedArgs as typeof args);
        assertResultInTenant(result, orgId, model);
        return result;
      },
    },
  });
}

function createGlobalClient(base: PrismaClient) {
  return base.$extends({
    name: 'global-only',
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (!model) {
          throw new TenantScopeError(`Raw command ${operation} is not allowed.`);
        }
        assertGlobalModel(model);
        const result: unknown = await query(args);
        return result;
      },
    },
  });
}

function createDirectoryClient(base: PrismaClient) {
  return base.$extends({
    name: 'directory',
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (!model) {
          throw new TenantScopeError(`Raw command ${operation} is not allowed.`);
        }
        // Reads need no organisation; writes are refused without one.
        const actorOrgId = currentContext()?.actor?.orgId;
        assertDirectoryCall(model, operation, args as Record<string, unknown>, actorOrgId);
        const result: unknown = await query(args);
        return result;
      },
    },
  });
}

/** Reaches tenant data. Every call is limited to the organisation in the request context. */
export type TenantDb = ReturnType<typeof createTenantClient>;

/** Reaches only models that hold no tenant data, such as the list of organisations. */
export type GlobalDb = ReturnType<typeof createGlobalClient>;

/**
 * What route handlers may use of the global models: people by email and
 * organisation names. Never sessions or credentials. The type lists only the
 * two models, and every call is checked at run time as well.
 */
export type DirectoryDb = Pick<ReturnType<typeof createDirectoryClient>, 'organisation' | 'user'>;

/** The tenant client inside a transaction. This is what route handlers receive. */
export type TenantTransaction = Parameters<Parameters<TenantDb['$transaction']>[0]>[0];

export interface Database {
  tenant: TenantDb;
  /** Every global model, including sessions and credentials. Only platform/auth uses it. */
  global: GlobalDb;
  /** The admin portal's client: account models across tenants, never student data. See admin-client.ts. */
  admin: AdminDb;
  /** Admin credentials and sessions, for platform/admin-auth only. */
  adminAuth: AdminAuthDb;
  /** Sealed platform email payloads, for the background sender only. */
  emailOutbox: EmailOutboxDb;
  directory: DirectoryDb;
  /** Resolves when the database answers. Used by the readiness check. */
  ping(): Promise<void>;
  disconnect(): Promise<void>;
}

/**
 * Opens the database and returns the guarded clients.
 *
 * @param databaseUrl - MongoDB connection string. Must be a replica set: transactions need one
 */
export function createDatabase(databaseUrl: string): Database {
  const base = new PrismaClient({ datasourceUrl: databaseUrl });
  return {
    tenant: createTenantClient(base),
    global: createGlobalClient(base),
    admin: createAdminClient(base),
    adminAuth: createAdminAuthClient(base),
    emailOutbox: createEmailOutboxClient(base),
    directory: createDirectoryClient(base),
    ping: async () => {
      await base.$runCommandRaw({ ping: 1 });
    },
    disconnect: () => base.$disconnect(),
  };
}
