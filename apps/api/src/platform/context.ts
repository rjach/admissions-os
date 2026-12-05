import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@aos/shared';

/** Who is acting. Built from the session on the server, never from request input. */
export interface Actor {
  userId: string;
  orgId: string;
  role: Role;
  branchIds: readonly string[];
}

export interface RequestContext {
  requestId: string;
  /** Present for tenant work. The database client reads the organisation from here. */
  actor?: Actor;
}

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Runs work with a request context. Everything awaited inside sees the same
 * context, so the tenant never has to be passed from function to function,
 * where it could be dropped or swapped.
 */
export function runWithContext<TResult>(context: RequestContext, work: () => TResult): TResult {
  return storage.run(context, work);
}

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}

export class TenantContextMissingError extends Error {
  constructor(attempted: string) {
    super(
      `No organisation is set for this work (${attempted}). ` +
        'Tenant data can only be reached inside a tenant route or runAsTenant().',
    );
    this.name = 'TenantContextMissingError';
  }
}

/**
 * The organisation the current work belongs to.
 *
 * @param attempted - What was being attempted, for the error message
 * @throws TenantContextMissingError when there is none. Fail closed: no tenant, no data.
 */
export function requireOrgId(attempted: string): string {
  const orgId = storage.getStore()?.actor?.orgId;
  if (!orgId) throw new TenantContextMissingError(attempted);
  return orgId;
}
