import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@aos/shared';

/** Who is acting. Built from the session on the server, never from request input. */
export interface Actor {
  userId: string;
  orgId: string;
  role: Role;
  branchIds: readonly string[];
  /**
   * `support`: Admissions OS support in a support session, read only, with
   * `userId` PLATFORM_SUPPORT_ACTOR_ID. Absent or `member`: a member of staff.
   */
  kind?: 'member' | 'support';
}

/**
 * A student in the student portal. Built from the portal session on the server,
 * never from request input. It has no staff role, so it can never pass a staff
 * permission check, and every portal query is limited to `studentId`.
 */
export interface StudentActor {
  kind: 'student';
  portalAccountId: string;
  studentId: string;
  orgId: string;
}

/**
 * Staff work sets `actor`; portal work sets `student`. Never both: the tenant
 * client would not know whose organisation to use.
 */
export type RequestContext =
  | {
      requestId: string;
      /** Present for staff tenant work. The database client reads the organisation from here. */
      actor?: Actor;
      student?: never;
    }
  | {
      requestId: string;
      actor?: never;
      /** Present for portal work. The database client reads the organisation from here. */
      student: StudentActor;
    };

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Runs work with a request context. Everything awaited inside sees the same
 * context, so the tenant never has to be passed from function to function,
 * where it could be dropped or swapped.
 *
 * The work is awaited inside the context because database queries are lazy:
 * `() => db.student.findMany()` returns a query that runs only when awaited.
 * Awaited outside, it would run with no organisation and be refused.
 *
 * @param context - The request ID and, for tenant work, the actor
 * @param work - Asynchronous work to run as that actor
 * @returns The work's result
 */
export function runWithContext<TResult>(
  context: RequestContext,
  work: () => Promise<TResult>,
): Promise<TResult> {
  return storage.run(context, async () => await work());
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
  const context = storage.getStore();
  const orgId = context?.actor?.orgId ?? context?.student?.orgId;
  if (!orgId) throw new TenantContextMissingError(attempted);
  return orgId;
}
