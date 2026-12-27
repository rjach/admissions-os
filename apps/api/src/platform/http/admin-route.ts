import { canAdmin, type AdminAction } from '@aos/shared';
import { parse, type $ZodType } from 'zod/v4/core';
import { adminCookieFor, type AdminActor, type AdminCookie } from '../admin-auth/admin-session';
import { recordSupportAudit } from '../audit/audit';
import { runWithContext } from '../context';
import type { AdminTransaction } from '../db/admin-client';
import { AppError } from '../errors';
import { ADMIN_PATH_PREFIX, parseInput, type InputSchemas, type RegisteredRoute } from './route';

/**
 * The admin portal's request pipeline (docs/12-platform-admin.md). The same
 * order as tenantRoute, with the admin session, the admin permission matrix
 * and the admin client in place of the customer ones:
 *
 *   authenticate the admin session -> authorise by platform role -> validate
 *   input -> run (for a change: in a transaction, with a required reason and
 *   an admin audit event, and a copy to the tenant's own audit log where the
 *   route says so) -> validate output
 *
 * Every admin route lives under /admin/. Customer routes cannot (route.ts).
 */

type Schema<TValue> = $ZodType<TValue>;
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const READ_METHOD: HttpMethod = 'GET';

interface ParsedInput<TBody, TQuery, TParams> {
  body: TBody;
  query: TQuery;
  params: TParams;
}

export interface AdminHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
  actor: AdminActor;
  /** Account models only (admin-client.ts). Inside the change's transaction for a change. */
  db: AdminTransaction;
  requestId: string;
}

/** A change an admin made to one organisation, copied to that organisation's audit log. */
export interface TenantAuditCopy {
  orgId: string;
  resourceType: string;
  resourceId: string;
}

interface AdminRouteDefinition<TBody, TQuery, TParams, TOutput> {
  method: HttpMethod;
  /** Must start with /admin/. */
  url: string;
  action: AdminAction;
  input?: InputSchemas<TBody, TQuery, TParams>;
  /** The response is parsed through this, so a field not listed here is never sent. */
  output: Schema<TOutput>;
  /** Required for every route that changes data. */
  audit?: {
    action: string;
    target: (output: TOutput) => { type: string; id: string };
    /** Plan and account changes the tenant must see ("changed by Admissions OS support"). */
    tenantCopy?: (output: TOutput) => TenantAuditCopy;
    /**
     * Set when the change runs on a client this pipeline does not hold: staff
     * accounts live in platform/admin-auth. The handler passes the reason and
     * the request ID to that service, which writes this audit event in the
     * change's own transaction. The pipeline then writes none, and opens no
     * transaction of its own.
     */
    recordedWithChange?: true;
  };
  /** Notification after the admin change and its audit have committed. */
  onCommitted?: (context: { body: TBody; result: unknown }) => void | Promise<void>;
  /** Durable side effects, such as an email outbox row, written with the audited change. */
  onInTransaction?: (context: {
    db: AdminTransaction;
    actor: AdminActor;
    body: TBody;
    params: TParams;
    requestId: string;
    result: TOutput;
  }) => void | Promise<void>;
  handler: (context: AdminHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

export interface AdminPublicHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
  adminCookie: AdminCookie;
  requestId: string;
  clientAddress: string;
  userAgent: string;
}

interface AdminPublicRouteDefinition<TBody, TQuery, TParams, TOutput> {
  method: HttpMethod;
  url: string;
  input?: InputSchemas<TBody, TQuery, TParams>;
  output: Schema<TOutput>;
  rateLimit?: { max: number; timeWindow: string };
  handler: (context: AdminPublicHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

const REASON_REQUIRED = 'A reason is required for every change';

function assertAdminPath(method: string, url: string): void {
  if (!url.startsWith(`${ADMIN_PATH_PREFIX}/`)) {
    throw new Error(`Admin route ${method} ${url} must live under ${ADMIN_PATH_PREFIX}/.`);
  }
}

/**
 * The reason from a parsed change body. The body schema requires it already;
 * this refuses a route that forgot to, instead of writing an audit event without one.
 */
function reasonFrom(body: unknown): string {
  const reason =
    typeof body === 'object' && body !== null && 'reason' in body ? body.reason : undefined;
  if (typeof reason === 'string' && reason.trim().length > 0) return reason;
  throw new AppError('invalid_input', REASON_REQUIRED, {
    issues: [{ path: 'body.reason', message: REASON_REQUIRED }],
  });
}

/**
 * Declares an admin portal route.
 *
 * @param definition - Admin permission, schemas, audit description and handler
 * @returns The route, to be listed in the module's routes
 * @throws Error at start-up for a path outside /admin/, or a change with no audit or no body
 */
export function adminRoute<
  TBody = undefined,
  TQuery = undefined,
  TParams = undefined,
  TOutput = unknown,
>(definition: AdminRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
  assertAdminPath(definition.method, definition.url);
  const changesData = definition.method !== READ_METHOD;
  if (changesData && (!definition.audit || !definition.input?.body)) {
    throw new Error(
      `Admin route ${definition.method} ${definition.url} changes data and must declare an audit event and a body with a reason.`,
    );
  }
  if (definition.audit?.recordedWithChange && definition.audit.tenantCopy) {
    throw new Error(
      `Admin route ${definition.method} ${definition.url} cannot copy to a tenant an event its service records.`,
    );
  }

  return (app, { db, resolveAdminSession }) => {
    app.route({
      method: definition.method,
      url: definition.url,
      handler: async (request) => {
        const actor = resolveAdminSession ? await resolveAdminSession(request) : null;
        if (!actor) throw new AppError('unauthenticated', 'Sign in to continue');
        if (!canAdmin(actor.roles, definition.action)) {
          throw new AppError('forbidden', 'You do not have permission to do this', {
            logContext: { action: definition.action, staffId: actor.staffId },
          });
        }
        const input = parseInput(definition.input, request);
        const requestId = request.id;

        // No actor in the context: the tenant client refuses every call made in here.
        const output = await runWithContext({ requestId }, async () => {
          const audit = definition.audit;
          if (!changesData || !audit) {
            return definition.handler({ ...input, actor, requestId, db: db.admin });
          }
          const reason = reasonFrom(input.body);
          if (audit.recordedWithChange) {
            return definition.handler({ ...input, actor, requestId, db: db.admin });
          }
          return db.admin.$transaction(async (transaction) => {
            const result = await definition.handler({
              ...input,
              actor,
              requestId,
              db: transaction,
            });
            if (definition.onInTransaction) {
              await definition.onInTransaction({
                db: transaction,
                actor,
                body: input.body,
                params: input.params,
                requestId,
                result,
              });
            }
            const target = audit.target(result);
            await transaction.platformAuditEvent.create({
              data: {
                staffId: actor.staffId,
                action: audit.action,
                targetType: target.type,
                targetId: target.id,
                reason,
                requestId,
              },
              select: { id: true },
            });
            if (audit.tenantCopy) {
              // Written before the admin transaction commits: if the copy fails, the change is undone.
              await recordSupportAudit(db, audit.tenantCopy(result), audit.action, requestId);
            }
            return result;
          });
        });

        if (definition.onCommitted) {
          try {
            await definition.onCommitted({ body: input.body, result: output });
          } catch {
            request.log.warn(
              { action: definition.audit?.action },
              'post-commit notification failed',
            );
          }
        }
        return parse(definition.output, output);
      },
    });
  };
}

/**
 * Declares an admin sign-in step: no admin session yet. It runs with no
 * organisation in its context, and its handler reaches accounts only through
 * the admin account service its module was given.
 */
export function adminPublicRoute<
  TBody = undefined,
  TQuery = undefined,
  TParams = undefined,
  TOutput = unknown,
>(definition: AdminPublicRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
  assertAdminPath(definition.method, definition.url);
  return (app, { secureAdminCookies }) => {
    app.route({
      method: definition.method,
      url: definition.url,
      ...(definition.rateLimit ? { config: { rateLimit: definition.rateLimit } } : {}),
      handler: async (request, reply) => {
        const input = parseInput(definition.input, request);
        const output = await runWithContext({ requestId: request.id }, () =>
          definition.handler({
            ...input,
            requestId: request.id,
            adminCookie: adminCookieFor(request, reply, secureAdminCookies ?? true),
            clientAddress: request.ip.slice(0, 64),
            userAgent:
              typeof request.headers['user-agent'] === 'string'
                ? request.headers['user-agent'].slice(0, 160)
                : 'unknown',
          }),
        );
        return parse(definition.output, output);
      },
    });
  };
}
