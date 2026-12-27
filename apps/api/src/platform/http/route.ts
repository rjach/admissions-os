import {
  can,
  ObjectIdSchema,
  ORGANISATION_SUSPENDED_MESSAGE,
  SUPPORT_READ_ONLY_MESSAGE,
  type Action,
  type FieldIssue,
  type OrganisationStatus,
} from '@aos/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parse, safeParse, type $ZodType } from 'zod/v4/core';
import { recordAudit } from '../audit/audit';
import type { AdminSessionResolver } from '../admin-auth/admin-session';
import type { SessionResolver, StaffSessionActor } from '../auth/session';
import { sessionCookieFor, type SessionCookie } from '../auth/session-cookie';
import { runWithContext, TenantContextMissingError } from '../context';
import type { Database, DirectoryDb, TenantTransaction } from '../db/database';
import { TenantScopeError } from '../db/tenant-scope';
import { AppError } from '../errors';
import { productEventFor, type CaptureProductEvent } from '../product-analytics';

/**
 * The request pipeline. Every route is declared with `tenantRoute` or
 * `publicRoute`; there is no other way to add one. That is what makes the
 * order below impossible to skip:
 *
 *   authenticate -> refuse an actor of unknown kind -> authorise -> keep a
 *   support session to reads, auditing a refusal -> refuse a change by a
 *   suspended organisation -> validate input -> audit a support session's
 *   request -> run inside the
 *   tenant context (and a transaction, with the audit event, for changes)
 *   -> validate output
 *
 * See .claude/rules/security.md.
 */

/**
 * Any Zod schema. The core type is used so that schemas from @aos/shared
 * (written with zod/mini to keep the web bundle small) and schemas written
 * here with full zod are both accepted.
 */
type Schema<TValue> = $ZodType<TValue>;

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const READ_METHOD: HttpMethod = 'GET';

/** Written to the organisation's audit log for every request a support session runs. */
export const SUPPORT_READ_AUDIT_ACTION = 'support.read';
/** Written to the organisation's audit log for every request a support session is refused. */
export const SUPPORT_REFUSED_AUDIT_ACTION = 'support.refused';
const SUPPORT_RESOURCE_TYPE = 'route';
/** Written in place of a path value that is not an ID, so free text never reaches the audit log. */
const NOT_AN_ID = 'not_an_id';
const PATH_PARAMETER = /:([A-Za-z0-9_]+)/g;
const ACTOR_KINDS: ReadonlySet<unknown> = new Set(['member', 'support']);
const NOT_FOR_SUPPORT = 'Support access cannot open this';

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
  captureProductEvent?: CaptureProductEvent;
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
  /** A member of staff, or Admissions OS support in a support session (`kind`). */
  actor: StaffSessionActor;
  /** Already limited to the actor's organisation. Handlers have no other way to reach data. */
  db: TenantTransaction;
  /** People by email and organisation names. Never sessions or credentials. */
  directory: DirectoryDb;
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
  /** IDs-only notification after the audited transaction commits. Never query or send secrets here. */
  onCommitted?: (context: {
    actor: StaffSessionActor;
    body: TBody;
    params: TParams;
    /** Handler result before the output schema strips internal notification metadata. */
    result: unknown;
  }) => void | Promise<void>;
  /** Durable side effects, such as an email outbox row, written with the audited change. */
  onInTransaction?: (context: {
    db: TenantTransaction;
    actor: StaffSessionActor;
    body: TBody;
    params: TParams;
    requestId: string;
    result: TOutput;
  }) => void | Promise<void>;
  /**
   * A change a suspended organisation may still make: leaving it, reading or
   * exporting through a POST, answering a data request, removing access.
   * Every other change is refused with `organisation_suspended`. Reads are
   * always open, so a GET may not set this.
   */
  allowedWhileSuspended?: true;
  /**
   * A read sent as a POST (a search) that a support session may run. Every
   * other change is refused to support with `support_read_only`. Never set it
   * on a reveal, a download link or an export. Reads are open to support, so
   * a GET may not set this.
   */
  allowedForSupport?: true;
  /**
   * A read a support session may not run: one that returns a credential, a
   * document link or a value revealed in clear. Only a GET may set this;
   * changes are refused to support already.
   */
  forbiddenForSupport?: true;
  handler: (context: TenantHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

export interface PublicHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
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

/**
 * Refuses at start-up a read marked as allowed while suspended. Reads are
 * always open, and the mark on a read would only hide that it means nothing.
 */
export function assertSuspensionMarkOnChange(
  method: HttpMethod,
  url: string,
  allowedWhileSuspended: true | undefined,
): void {
  if (method === READ_METHOD && allowedWhileSuspended) {
    throw new Error(
      `Route ${method} ${url} is a read: reads are always open, so it cannot set allowedWhileSuspended.`,
    );
  }
}

/**
 * Refuses at start-up a support mark that means nothing: allowing a read
 * (reads are open to support) or forbidding a change (changes are refused).
 */
export function assertSupportMarks(
  method: HttpMethod,
  url: string,
  marks: { allowedForSupport?: true; forbiddenForSupport?: true },
): void {
  if (method === READ_METHOD && marks.allowedForSupport) {
    throw new Error(
      `Route ${method} ${url} is a read: reads are open to support, so it cannot set allowedForSupport.`,
    );
  }
  if (method !== READ_METHOD && marks.forbiddenForSupport) {
    throw new Error(
      `Route ${method} ${url} is a change: changes are refused to support, so it cannot set forbiddenForSupport.`,
    );
  }
}

/**
 * Refuses an actor whose kind is not one this pipeline knows. The resolver
 * only makes members and support, so anything else is a bug: fail closed.
 *
 * @throws AppError forbidden
 */
function assertKnownActorKind(actor: StaffSessionActor): void {
  if (ACTOR_KINDS.has(actor.kind)) return;
  throw new AppError('forbidden', 'You do not have permission to do this', {
    logContext: { reason: 'unknown_actor_kind' },
  });
}

/**
 * Keeps a support session to reading. A GET runs unless the route forbids it
 * to support; any other method runs only when the route allows it to support.
 *
 * @returns null when support may run the route; otherwise the refusal to throw:
 *   support_read_only for a change, forbidden for a read forbidden to support
 */
function supportRefusal(
  method: HttpMethod,
  marks: { allowedForSupport?: true; forbiddenForSupport?: true },
  logContext: Record<string, string>,
): AppError | null {
  if (method === READ_METHOD) {
    if (!marks.forbiddenForSupport) return null;
    return new AppError('forbidden', NOT_FOR_SUPPORT, { logContext });
  }
  if (marks.allowedForSupport) return null;
  return new AppError('support_read_only', SUPPORT_READ_ONLY_MESSAGE, { logContext });
}

/**
 * The route a support session asked for, as its audit resource: the method,
 * the route pattern, then each path parameter in the pattern's order as
 * `name=id`. Only values in the ID format are kept; anything else is written
 * as `not_an_id`. Query and body values are never included.
 */
function supportResourceId(route: { method: HttpMethod; url: string }, params: unknown): string {
  const values = (typeof params === 'object' && params !== null ? params : {}) as Record<
    string,
    unknown
  >;
  const parts = [`${route.method} ${route.url}`];
  for (const [, name] of route.url.matchAll(PATH_PARAMETER)) {
    if (name === undefined) continue;
    const value = values[name];
    const id = typeof value === 'string' && safeParse(ObjectIdSchema, value).success ? value : null;
    parts.push(`${name}=${id ?? NOT_AN_ID}`);
  }
  return parts.join(' ');
}

/** Writes one support event in its own short transaction, before the request runs or is refused. */
async function auditSupportRequest(
  db: Database,
  actor: StaffSessionActor,
  requestId: string,
  event: { action: string; resourceId: string },
): Promise<void> {
  await runWithContext({ requestId, actor }, () =>
    db.tenant.$transaction((transaction) =>
      recordAudit(transaction, actor, requestId, {
        action: event.action,
        resourceType: SUPPORT_RESOURCE_TYPE,
        resourceId: event.resourceId,
      }),
    ),
  );
}

/**
 * Writes `support.refused`, then the caller throws the refusal. A refusal
 * changes nothing, so it has no transaction of its own to join. If the event
 * cannot be written the request is refused all the same (fail closed); the
 * failure is logged with IDs only. A tenant guard error is never swallowed.
 */
async function auditSupportRefusal(
  db: Database,
  actor: StaffSessionActor,
  request: FastifyRequest,
  resourceId: string,
): Promise<void> {
  try {
    await auditSupportRequest(db, actor, request.id, {
      action: SUPPORT_REFUSED_AUDIT_ACTION,
      resourceId,
    });
  } catch (error) {
    if (error instanceof TenantScopeError || error instanceof TenantContextMissingError)
      throw error;
    request.log.error(
      { event: 'support_refusal_not_audited', orgId: actor.orgId },
      'support.refused could not be written; the request is refused anyway',
    );
  }
}

/**
 * Refuses a change by a suspended organisation unless the route allows it.
 * Shared with the portal pipeline so both refuse with the same code and words.
 *
 * @throws AppError organisation_suspended
 */
export function assertChangeAllowed(
  method: HttpMethod,
  organisationStatus: OrganisationStatus,
  allowedWhileSuspended: true | undefined,
  logContext: Record<string, string>,
): void {
  if (method === READ_METHOD || allowedWhileSuspended) return;
  if (organisationStatus === 'active') return;
  throw new AppError('organisation_suspended', ORGANISATION_SUSPENDED_MESSAGE, { logContext });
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
  assertSuspensionMarkOnChange(definition.method, definition.url, definition.allowedWhileSuspended);
  assertSupportMarks(definition.method, definition.url, definition);
  const changesData = definition.method !== READ_METHOD;
  if (changesData && !definition.audit) {
    throw new Error(
      `Route ${definition.method} ${definition.url} changes data and must declare an audit event.`,
    );
  }
  if ((definition.onCommitted || definition.onInTransaction) && !definition.audit) {
    throw new Error(
      `Route ${definition.method} ${definition.url} needs an audit to notify after commit.`,
    );
  }

  return (app, { db, resolveSession, secureCookies, captureProductEvent }) => {
    app.route({
      method: definition.method,
      url: definition.url,
      handler: async (request, reply) => {
        const actor = await resolveSession(request);
        if (!actor) throw new AppError('unauthenticated', 'Sign in to continue');
        assertKnownActorKind(actor);
        if (!can(actor.role, definition.action)) {
          throw new AppError('forbidden', 'You do not have permission to do this', {
            logContext: { action: definition.action, userId: actor.userId },
          });
        }
        const supportResource =
          actor.kind === 'support' ? supportResourceId(definition, request.params) : null;
        if (supportResource !== null) {
          const refusal = supportRefusal(definition.method, definition, {
            action: definition.action,
            orgId: actor.orgId,
          });
          if (refusal) {
            await auditSupportRefusal(db, actor, request, supportResource);
            throw refusal;
          }
        }
        assertChangeAllowed(
          definition.method,
          actor.organisationStatus,
          definition.allowedWhileSuspended,
          { action: definition.action, orgId: actor.orgId },
        );
        const input = parseInput(definition.input, request);
        const requestId = request.id;
        if (supportResource !== null) {
          await auditSupportRequest(db, actor, requestId, {
            action: SUPPORT_READ_AUDIT_ACTION,
            resourceId: supportResource,
          });
        }
        const shared = {
          ...input,
          actor,
          requestId,
          directory: db.directory,
          sessionCookie: sessionCookieFor(request, reply, secureCookies),
        };

        const output = await runWithContext({ requestId, actor }, async () => {
          const audit = definition.audit;
          if (!audit) {
            return definition.handler({ ...shared, db: db.tenant });
          }
          return db.tenant.$transaction(async (transaction) => {
            const result = await definition.handler({ ...shared, db: transaction });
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
            const resource = audit.resource(result);
            await recordAudit(transaction, actor, requestId, {
              action: audit.action,
              resourceType: resource.type,
              resourceId: resource.id,
            });
            return result;
          });
        });

        if (definition.onCommitted) {
          try {
            await definition.onCommitted({
              actor,
              body: input.body,
              params: input.params,
              result: output,
            });
          } catch {
            request.log.warn(
              { action: definition.audit?.action },
              'post-commit notification failed',
            );
          }
        }
        const parsed = parse(definition.output, output);
        if (definition.audit && captureProductEvent) {
          const event = productEventFor(definition.audit.action, actor.orgId, requestId);
          if (event) {
            try {
              captureProductEvent(event);
            } catch {
              // A telemetry failure cannot turn a committed business change into an API failure.
            }
          }
        }
        return parsed;
      },
    });
  };
}

/**
 * Declares a route that needs no sign-in: a health check, or a sign-in step.
 * The handler gets no database client at all. A sign-in step reaches data
 * only through the operations platform/auth gives its module.
 */
export function publicRoute<
  TBody = undefined,
  TQuery = undefined,
  TParams = undefined,
  TOutput = unknown,
>(definition: PublicRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
  assertNotAdminPath(definition.method, definition.url);
  return (app, { secureCookies }) => {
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
            sessionCookie: sessionCookieFor(request, reply, secureCookies),
          }),
        );
        return parse(definition.output, output);
      },
    });
  };
}
