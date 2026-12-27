import type { OrganisationStatus } from '@aos/shared';
import type { FastifyContextConfig } from 'fastify';
import { parse, type $ZodType } from 'zod/v4/core';
import { recordAudit, studentAuditActor } from '../audit/audit';
import { runWithContext, type StudentActor } from '../context';
import type { DirectoryDb, TenantTransaction } from '../db/database';
import { AppError } from '../errors';
import { productEventFor } from '../product-analytics';
import {
  portalCookieFor,
  type PortalCookie,
  type PortalSessionResolver,
} from '../portal-auth/portal-session';
import {
  assertChangeAllowed,
  assertSuspensionMarkOnChange,
  parseInput,
  type InputSchemas,
  type RegisteredRoute,
} from './route';

/**
 * The student portal's request pipeline (founder's decision, area 8). The same
 * order as tenantRoute, with the portal session in place of the staff one:
 *
 *   authenticate the portal session -> refuse a change when the student's
 *   organisation is suspended -> validate input -> run inside the tenant
 *   context as the student (and a transaction, with the audit event, for
 *   changes) -> validate output
 *
 * There is no permission check: a student acts only on their own record, and
 * every handler is given the student's ID from the session, never from input.
 *
 * Every portal route lives under /portal/, and nothing else may: buildApp
 * refuses at start-up a /portal/ route not declared here, and a route declared
 * here outside /portal/ (app.ts, `assertPipelineOwnsPath`). Changes to /portal/
 * routes are accepted only from the portal's origin.
 */

type Schema<TValue> = $ZodType<TValue>;
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const READ_METHOD: HttpMethod = 'GET';

/** Portal routes live under this path and nowhere else. */
export const PORTAL_PATH_PREFIX = '/portal';

/**
 * Marks a route as declared by this file. buildApp reads it to refuse any
 * other route under /portal/, and any portal route elsewhere.
 */
export const PORTAL_PIPELINE = 'portal';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Set only by createPortalRoutes. */
    aosPipeline?: typeof PORTAL_PIPELINE;
  }
}

/** What the portal pipeline needs from start-up. */
export interface PortalPipelineDependencies {
  resolvePortalSession: PortalSessionResolver;
  /** Secure, `__Host-` portal cookie, from usesSecurePortalCookies. */
  secureCookies: boolean;
}

interface ParsedInput<TBody, TQuery, TParams> {
  body: TBody;
  query: TQuery;
  params: TParams;
}

export interface PortalHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
  /** From the session. Every query the handler makes is about this student only. */
  student: StudentActor;
  /** Already limited to the student's organisation. Inside the change's transaction for a change. */
  db: TenantTransaction;
  /** Organisation names. Reads only: writes need a staff actor. */
  directory: DirectoryDb;
  portalCookie: PortalCookie;
  requestId: string;
}

interface PortalRouteDefinition<TBody, TQuery, TParams, TOutput> {
  method: HttpMethod;
  /** Must start with /portal/. */
  url: string;
  input?: InputSchemas<TBody, TQuery, TParams>;
  /** The response is parsed through this, so a field not listed here is never sent. */
  output: Schema<TOutput>;
  /** Required for every route that changes data. */
  audit?: {
    action: string;
    resource: (output: TOutput) => { type: string; id: string };
  };
  /**
   * A change the student may still make while their organisation is
   * suspended: consent, data requests, complaints, the portal language.
   * Uploads, messages and the rest are refused. Reads are always open.
   */
  allowedWhileSuspended?: true;
  handler: (context: PortalHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

export interface PortalPublicHandlerContext<TBody, TQuery, TParams> extends ParsedInput<
  TBody,
  TQuery,
  TParams
> {
  portalCookie: PortalCookie;
  requestId: string;
}

interface PortalPublicRouteDefinition<TBody, TQuery, TParams, TOutput> {
  method: HttpMethod;
  url: string;
  input?: InputSchemas<TBody, TQuery, TParams>;
  output: Schema<TOutput>;
  rateLimit?: { max: number; timeWindow: string };
  handler: (context: PortalPublicHandlerContext<TBody, TQuery, TParams>) => Promise<TOutput>;
}

function assertPortalPath(method: string, url: string): void {
  if (!url.startsWith(`${PORTAL_PATH_PREFIX}/`)) {
    throw new Error(`Portal route ${method} ${url} must live under ${PORTAL_PATH_PREFIX}/.`);
  }
}

/**
 * The status of the student's organisation. A portal session whose
 * organisation is gone acts as nobody.
 *
 * @throws AppError unauthenticated when the organisation does not exist
 */
async function organisationStatusOf(
  directory: DirectoryDb,
  orgId: string,
): Promise<OrganisationStatus> {
  const organisation = await directory.organisation.findUnique({
    where: { id: orgId },
    select: { status: true },
  });
  if (!organisation) throw new AppError('unauthenticated', 'Sign in to continue');
  return organisation.status;
}

function portalConfig(rateLimit?: { max: number; timeWindow: string }): FastifyContextConfig {
  return { aosPipeline: PORTAL_PIPELINE, ...(rateLimit ? { rateLimit } : {}) };
}

/**
 * The portal route declarations, bound to the portal session resolver built
 * at start-up. Modules receive these and never the resolver.
 *
 * @param pipeline - The portal session resolver and cookie setting
 */
export function createPortalRoutes(pipeline: PortalPipelineDependencies) {
  /**
   * Declares a route the signed-in student calls about their own record.
   *
   * @throws Error at start-up for a path outside /portal/, or a change with no audit event
   */
  function portalRoute<
    TBody = undefined,
    TQuery = undefined,
    TParams = undefined,
    TOutput = unknown,
  >(definition: PortalRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
    assertPortalPath(definition.method, definition.url);
    assertSuspensionMarkOnChange(
      definition.method,
      definition.url,
      definition.allowedWhileSuspended,
    );
    const changesData = definition.method !== READ_METHOD;
    if (changesData && !definition.audit) {
      throw new Error(
        `Portal route ${definition.method} ${definition.url} changes data and must declare an audit event.`,
      );
    }

    return (app, { db, captureProductEvent }) => {
      app.route({
        method: definition.method,
        url: definition.url,
        config: portalConfig(),
        handler: async (request, reply) => {
          const student = await pipeline.resolvePortalSession(request);
          if (!student) throw new AppError('unauthenticated', 'Sign in to continue');
          if (changesData && !definition.allowedWhileSuspended) {
            // Looked up only for the changes it can refuse, so reads cost nothing extra.
            const status = await organisationStatusOf(db.directory, student.orgId);
            assertChangeAllowed(definition.method, status, undefined, {
              portalAccountId: student.portalAccountId,
              orgId: student.orgId,
            });
          }
          const input = parseInput(definition.input, request);
          const requestId = request.id;
          const shared = {
            ...input,
            student,
            requestId,
            directory: db.directory,
            portalCookie: portalCookieFor(request, reply, pipeline.secureCookies),
          };

          const output = await runWithContext({ requestId, student }, async () => {
            const audit = definition.audit;
            if (!audit) return definition.handler({ ...shared, db: db.tenant });
            return db.tenant.$transaction(async (transaction) => {
              const result = await definition.handler({ ...shared, db: transaction });
              const resource = audit.resource(result);
              await recordAudit(transaction, studentAuditActor(student), requestId, {
                action: audit.action,
                resourceType: resource.type,
                resourceId: resource.id,
              });
              return result;
            });
          });

          const parsed = parse(definition.output, output);
          if (definition.audit && captureProductEvent) {
            const event = productEventFor(definition.audit.action, student.orgId, requestId);
            // After the commit. The sender never throws or waits.
            if (event) captureProductEvent(event);
          }
          return parsed;
        },
      });
    };
  }

  /**
   * Declares a portal sign-in step: no portal session yet. The handler gets no
   * database client; it reaches data only through the portal sign-in
   * operations its module was given (platform/portal-auth).
   *
   * @throws Error at start-up for a path outside /portal/
   */
  function portalPublicRoute<
    TBody = undefined,
    TQuery = undefined,
    TParams = undefined,
    TOutput = unknown,
  >(definition: PortalPublicRouteDefinition<TBody, TQuery, TParams, TOutput>): RegisteredRoute {
    assertPortalPath(definition.method, definition.url);
    return (app) => {
      app.route({
        method: definition.method,
        url: definition.url,
        config: portalConfig(definition.rateLimit),
        handler: async (request, reply) => {
          const input = parseInput(definition.input, request);
          const output = await runWithContext({ requestId: request.id }, () =>
            definition.handler({
              ...input,
              requestId: request.id,
              portalCookie: portalCookieFor(request, reply, pipeline.secureCookies),
            }),
          );
          return parse(definition.output, output);
        },
      });
    };
  }

  return { portalRoute, portalPublicRoute };
}

export type PortalRoutes = ReturnType<typeof createPortalRoutes>;
