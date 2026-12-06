import { randomUUID } from 'node:crypto';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { ApiErrorBody } from '@aos/shared';
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import type { Env } from '../../config/env';
import { usesSecureAdminCookies } from '../admin-auth/admin-session';
import { usesSecureCookies } from '../auth/session-cookie';
import { reportUnexpectedError, type ReportError } from '../error-report';
import { AppError } from '../errors';
import { UNMATCHED_ROUTE } from '../logger';
import { ADMIN_PATH_PREFIX, type RegisteredRoute, type RouteDependencies } from './route';

const BODY_LIMIT_BYTES = 1024 * 1024;
const RATE_LIMIT_MAX_REQUESTS = 300;
const RATE_LIMIT_WINDOW = '1 minute';
const HTTP_TOO_MANY_REQUESTS = 429;
const DEFAULT_PROXY_HOPS = 1;
const HTTP_INTERNAL_ERROR = 500;
const HTTP_BAD_REQUEST = 400;
export const API_PREFIX = '/api';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AppDependencies extends Omit<
  RouteDependencies,
  'secureCookies' | 'secureAdminCookies'
> {
  env: Pick<Env, 'WEB_ORIGIN' | 'COOKIE_SECRET' | 'NODE_ENV'> &
    Partial<Pick<Env, 'ADMIN_ORIGIN' | 'TRUST_PROXY_HOPS'>>;
  logger: FastifyBaseLogger;
  routes: readonly RegisteredRoute[];
  /** Records unexpected errors. Defaults to the redacting logger alone. */
  reportError?: ReportError;
}

function errorBody(code: ApiErrorBody['error']['code'], message: string, requestId: string) {
  return { error: { code, message, requestId } } satisfies ApiErrorBody;
}

function isClientError(statusCode: number | undefined): boolean {
  return (
    statusCode !== undefined && statusCode >= HTTP_BAD_REQUEST && statusCode < HTTP_INTERNAL_ERROR
  );
}

function registerErrorHandling(app: FastifyInstance, reportError: ReportError): void {
  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send(errorBody('not_found', 'Not found', request.id));
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      request.log.info({ code: error.code, ...error.logContext }, 'request refused');
      const body: ApiErrorBody = errorBody(error.code, error.message, request.id);
      if (error.issues) body.error.issues = error.issues;
      return reply.status(error.httpStatus).send(body);
    }

    if ('statusCode' in error && error.statusCode === HTTP_TOO_MANY_REQUESTS) {
      return reply
        .status(HTTP_TOO_MANY_REQUESTS)
        .send(errorBody('rate_limited', 'Too many requests. Try again shortly', request.id));
    }

    // The framework refused the request itself: an empty or malformed JSON body,
    // an unsupported content type, a body over the limit. That is the client's
    // mistake, not ours. Only the framework's code is logged; its message can quote input.
    if ('statusCode' in error && isClientError(error.statusCode)) {
      request.log.info({ code: error.code }, 'request refused by the framework');
      return reply
        .status(HTTP_BAD_REQUEST)
        .send(errorBody('invalid_input', 'The request is not valid', request.id));
    }

    // Anything else is a bug or an outage. The client gets a code and the request ID
    // to quote to support, and never a stack trace, a query or an internal name.
    void reportError(request.log, error, {
      route: request.routeOptions.url ?? UNMATCHED_ROUTE,
    });
    return reply
      .status(HTTP_INTERNAL_ERROR)
      .send(errorBody('internal', 'Something went wrong', request.id));
  });
}

/** Trusts the given number of proxy hops, counted from the connection inwards. */
function trustNearestHops(hops: number): (address: string, hop: number) => boolean {
  return (_address, hop) => hop < hops;
}

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

const ADMIN_ROUTE_PREFIX = `${API_PREFIX}${ADMIN_PATH_PREFIX}`;

/**
 * Whether a request is for the admin portal. Decided by the route the router
 * matched, so an encoded or doubled path cannot reach an admin route while
 * being checked as a customer one. An unmatched request is judged by its path.
 */
function isAdminRequest(matchedUrl: string | undefined, rawUrl: string): boolean {
  const path = matchedUrl ?? rawUrl;
  return path === ADMIN_ROUTE_PREFIX || path.startsWith(`${ADMIN_ROUTE_PREFIX}/`);
}

/**
 * Refuses a request that changes data unless it comes from the app it belongs
 * to: customer routes only from the web app, admin routes only from the admin
 * portal. The session cookies are SameSite=Strict already; this is the second
 * lock, and the one that still holds between two apps on the same site (both
 * are served from localhost locally, and from subdomains of one domain in production).
 *
 * @param webOrigin - The customer web app
 * @param adminOrigin - The admin portal; when absent, every admin change is refused
 */
function refuseCrossSiteChanges(
  app: FastifyInstance,
  webOrigin: string,
  adminOrigin: string | undefined,
): void {
  const webAppOrigin = new URL(webOrigin).origin;
  const adminPortalOrigin = adminOrigin ? new URL(adminOrigin).origin : null;
  app.addHook('onRequest', (request, _reply, done) => {
    if (SAFE_METHODS.has(request.method)) {
      done();
      return;
    }
    const { origin, referer } = request.headers;
    const sender = origin === undefined ? originOf(referer) : originOf(origin);
    const forAdmin = isAdminRequest(request.routeOptions.url, request.url);
    const allowedOrigin = forAdmin ? adminPortalOrigin : webAppOrigin;
    if (sender !== null && sender === allowedOrigin) {
      done();
      return;
    }
    done(new AppError('forbidden', 'This request did not come from the Admissions OS app'));
  });
}

/**
 * Builds the HTTP server. Takes everything it needs as arguments, so tests can
 * build one with a fake database and a fake session.
 *
 * @param dependencies - Configuration, logger, database, session resolver and the routes to serve
 * @returns The server, not yet listening
 */
export async function buildApp(dependencies: AppDependencies): Promise<FastifyInstance> {
  const { env, logger, routes, db, resolveSession } = dependencies;
  const reportError = dependencies.reportError ?? reportUnexpectedError;

  const app: FastifyInstance = Fastify({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    bodyLimit: BODY_LIMIT_BYTES,
    // A number, never true: true would trust every address in X-Forwarded-For,
    // including ones the client wrote, and let it choose its own rate-limit key.
    trustProxy: trustNearestHops(env.TRUST_PROXY_HOPS ?? DEFAULT_PROXY_HOPS),
  });

  await app.register(helmet);
  await app.register(cors, { origin: env.WEB_ORIGIN, credentials: true });
  await app.register(cookie, { secret: env.COOKIE_SECRET });
  await app.register(compress);
  await app.register(rateLimit, { max: RATE_LIMIT_MAX_REQUESTS, timeWindow: RATE_LIMIT_WINDOW });

  registerErrorHandling(app, reportError);
  refuseCrossSiteChanges(app, env.WEB_ORIGIN, env.ADMIN_ORIGIN);

  const secureCookies = usesSecureCookies(env);
  const secureAdminCookies = env.ADMIN_ORIGIN
    ? usesSecureAdminCookies({ NODE_ENV: env.NODE_ENV, ADMIN_ORIGIN: env.ADMIN_ORIGIN })
    : secureCookies;
  await app.register(
    (api, _options, done) => {
      for (const register of routes) {
        register(api, {
          db,
          resolveSession,
          secureCookies,
          secureAdminCookies,
          ...(dependencies.resolveAdminSession
            ? { resolveAdminSession: dependencies.resolveAdminSession }
            : {}),
        });
      }
      done();
    },
    { prefix: API_PREFIX },
  );

  return app;
}
