import { can, type Action, type FieldIssue } from '@aos/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parse, safeParse, type $ZodType } from 'zod/v4/core';
import { recordAudit } from '../audit/audit';
import type { AdminSessionResolver } from '../admin-auth/admin-session';
import type { SessionResolver } from '../auth/session';
import { sessionCookieFor, type SessionCookie } from '../auth/session-cookie';
import { runWithContext, type Actor } from '../context';
import type { Database, GlobalDb, TenantTransaction } from '../db/database';
import { AppError } from '../errors';

/**
 * The request pipeline. Every route is declared with `tenantRoute` or
 * `publicRoute`; there is no other way to add one. That is what makes the
 * order below impossible to skip:
 *
 *   authenticate -> authorise -> validate input -> run inside the tenant
 *   context (and a transaction, with the audit event, for changes) ->
 *   validate output
 *
 * See .claude/rules/security.md.
 */

/**
 * Any Zod schema. The core type is used so that schemas from @aos/shared
 * (written with zod/mini to keep the web bundle small) and schemas written
 * here with full zod are both accepted.
 */
type Schema<TValue> = $ZodType<TValue>;

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const READ_METHOD: HttpMethod = 'GET';

/**
 * Admin portal routes live under this path and nowhere else, and customer
 * routes never do. The cross-site check and the admin pipeline both rely on it.
 */
export const ADMIN_PATH_PREFIX = '/admin';

export interface RouteDependencies {
  db: Database;
  resolveSession: SessionResolver;
  /** Mark cookies Secure. True in production; false for the plain-http local stack. */
  secureCookies: boolean;
  /** The admin portal's session resolver. Absent when the portal is not configured. */
  resolveAdminSession?: AdminSessionResolver;
  /** Secure, `__Host-` admin cookie. True in production or when the portal is served over https. */
  secureAdminCookies?: boolean;
}

/** A route ready to be attached to the server. */
export type RegisteredRoute = (app: FastifyInstance, dependencies: RouteDependencies) => void;

export interface InputSchemas<TBody, TQuery, TParams> {
  body?: Schema<TBody>;
  query?: Schema<TQuery>;
  params?: Schema<TParams>;
}

interface ParsedInput<TBody, TQuery, TParams> {
  body: TBody;
  query: TQuery;
  params: TParams;
}

export interface TenantHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
  actor: Actor;
  /** Already limited to the actor's organisation. Handlers have no other way to reach data. */
  db: TenantTransaction;
  /** Models that hold no tenant data, such as users and sessions. Refuses every tenant model. */
  globalDb: GlobalDb;
  sessionCookie: SessionCookie;
  requestId: string;
}

/** Per-route limit on top of the server-wide one, for routes an attacker would hammer. */
interface RouteRateLimit {
  max: number;
  timeWindow: string;
}

interface TenantRouteDefinition<TBody, TQuery, TParams, TOutput> {
  method: HttpMethod;
  url: string;
  /** The permission needed, from the matrix in @aos/shared. */
  action: Action;
  input?: InputSchemas<TBody, TQuery, TParams>;
  /** The response is parsed through this, so a field not listed here is never sent. */
  output: Schema<TOutput>;
  /** Required for every route that changes data. */
  audit?: {
    action: string;
    resource: (output: TOutput) => { type: string; id: string };
  };
  handler: (context: TenantHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

export interface PublicHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
  db: Database;
  sessionCookie: SessionCookie;
  requestId: string;
}

interface PublicRouteDefinition<TBody, TQuery, TParams, TOutput> {
  method: HttpMethod;
  url: string;
  input?: InputSchemas<TBody, TQuery, TParams>;
  output: Schema<TOutput>;
  rateLimit?: RouteRateLimit;
  handler: (context: PublicHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

function assertNotAdminPath(method: string, url: string): void {
  if (url === ADMIN_PATH_PREFIX || url.startsWith(`${ADMIN_PATH_PREFIX}/`)) {
    throw new Error(
      `Route ${method} ${url} is under ${ADMIN_PATH_PREFIX}/, which only adminRoute may use.`,
    );
  }
}

function parsePart<TValue>(
  schema: Schema<TValue> | undefined,
  value: unknown,
  part: string,
  issues: FieldIssue[],
): TValue {
  if (!schema) return undefined as TValue;
  const parsed = safeParse(schema, value);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) {
    // Path and reason only. The rejected value may be personal data, so it is never echoed.
    issues.push({ path: [part, ...issue.path].join('.'), message: issue.message });
  }
  return undefined as TValue;
}

export function parseInput<TBody, TQuery, TParams>(
  schemas: InputSchemas<TBody, TQuery, TParams> | undefined,
  request: FastifyRequest,
): ParsedInput<TBody, TQuery, TParams> {
  const issues: FieldIssue[] = [];
  const input = {
    body: parsePart(schemas?.body, request.body, 'body', issues),
    query: parsePart(schemas?.query, request.query, 'query', issues),
    params: parsePart(schemas?.params, request.params, 'params', issues),
  };
  if (issues.length > 0) {
    throw new AppError('invalid_input', 'The request is not valid', { issues });
  }
  return input;
}

/**
 * Declares a route that reads or changes one organisation's data.
 *
 * @param definition - Permission, schemas, audit description and handler
 * @returns The route, to be listed in the module's routes
 * @throws Error at start-up when a route that changes data has no audit description
 */
export function tenantRoute<
  TBody = undefined,
  TQuery = undefined,
  TParams = undefined,
  TOutput = unknown,
>(definition: TenantRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
  assertNotAdminPath(definition.method, definition.url);
  const changesData = definition.method !== READ_METHOD;
  if (changesData && !definition.audit) {
    throw new Error(
      `Route ${definition.method} ${definition.url} changes data and must declare an audit event.`,
    );
  }

  return (app, { db, resolveSession, secureCookies }) => {
    app.route({
      method: definition.method,
      url: definition.url,
      handler: async (request, reply) => {
        const actor = await resolveSession(request);
        if (!actor) throw new AppError('unauthenticated', 'Sign in to continue');
        if (!can(actor.role, definition.action)) {
          throw new AppError('forbidden', 'You do not have permission to do this', {
            logContext: { action: definition.action, userId: actor.userId },
          });
        }
        const input = parseInput(definition.input, request);
        const requestId = request.id;
        const shared = {
          ...input,
          actor,
          requestId,
          globalDb: db.global,
          sessionCookie: sessionCookieFor(request, reply, secureCookies),
        };

        const output = await runWithContext({ requestId, actor }, async () => {
          const audit = definition.audit;
          if (!audit) {
            return definition.handler({ ...shared, db: db.tenant });
          }
          return db.tenant.$transaction(async (transaction) => {
            const result = await definition.handler({ ...shared, db: transaction });
            const resource = audit.resource(result);
            await recordAudit(transaction, actor, requestId, {
              action: audit.action,
              resourceType: resource.type,
              resourceId: resource.id,
            });
            return result;
          });
        });

        return parse(definition.output, output);
      },
    });
  };
}

/**
 * Declares a route that needs no sign-in: a health check, or a sign-in step.
 * The handler runs with no organisation in its context, so the tenant client
 * refuses every call until the handler sets one explicitly with runWithContext.
 */
export function publicRoute<
  TBody = undefined,
  TQuery = undefined,
  TParams = undefined,
  TOutput = unknown,
>(definition: PublicRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
  assertNotAdminPath(definition.method, definition.url);
  return (app, { db, secureCookies }) => {
    app.route({
      method: definition.method,
      url: definition.url,
      ...(definition.rateLimit ? { config: { rateLimit: definition.rateLimit } } : {}),
      handler: async (request, reply) => {
        const input = parseInput(definition.input, request);
        const output = await runWithContext({ requestId: request.id }, () =>
          definition.handler({
            ...input,
            db,
            requestId: request.id,
            sessionCookie: sessionCookieFor(request, reply, secureCookies),
          }),
        );
        return parse(definition.output, output);
      },
    });
  };
}
