import type { FastifyRequest } from 'fastify';
import { parse, type $ZodType } from 'zod/v4/core';
import { runWithContext, type Actor } from '../context';
import type { TenantTransaction } from '../db/database';
import { AppError } from '../errors';
import { systemActor } from '../jobs/system-actor';
import { parseInput, type RegisteredRoute } from './route';

/**
 * The pipeline for webhooks: requests from a vendor's servers, not from a
 * person (Release 1, area 9; docs/08-security-soc2.md, "WhatsApp"). There is
 * no session, so the order is:
 *
 *   verify the signature on the raw bytes -> find the organisation named in
 *   the path -> run inside that organisation's tenant context as the system
 *   actor, in a transaction -> validate output
 *
 * The organisation in the path says where to look, never who may act, as the
 * organisation in a portal token does: only a correct signature gets that far,
 * and the handler must still check that what the event names belongs to the
 * organisation. The path is the vendor's per-organisation callback URL.
 *
 * A vendor with one endpoint for every organisation (billing) uses
 * signedAccountWebhookRoute instead: the same order, with the organisation read
 * from the signed body after the signature check.
 *
 * Webhook routes live under /webhooks/ and nothing else may: buildApp refuses
 * at start-up a /webhooks/ route not declared here, and a webhook route
 * elsewhere. Because the signature is the proof of origin, buildApp does not
 * apply the browser origin check to these routes, and only to these routes.
 */

type Schema<TValue> = $ZodType<TValue>;

/** Webhook routes live under this path and nowhere else. */
export const WEBHOOK_PATH_PREFIX = '/webhooks';
/** The path parameter that names the organisation. */
export const WEBHOOK_ORGANISATION_PARAM = 'organisationId';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Set only by this file. buildApp reads it for the path and origin rules. */
    aosWebhook?: true;
  }
}

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/;

/** What a webhook handler may log: IDs, codes and counts. */
export interface WebhookLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
}

interface RouteRateLimit {
  max: number;
  timeWindow: string;
}

export interface SignedWebhookContext {
  /** The body exactly as received. Parse it only after this pipeline has checked its signature. */
  rawBody: Buffer;
  /** The system actor of the organisation in the path. Creates pass `orgId: actor.orgId`. */
  actor: Actor;
  /** Limited to that organisation, inside the request's transaction. */
  db: TenantTransaction;
  requestId: string;
  log: WebhookLogger;
}

interface SignedWebhookDefinition<TOutput> {
  /** Must start with /webhooks/ and name `:organisationId`. */
  url: string;
  bodyLimitBytes: number;
  rateLimit: RouteRateLimit;
  /**
   * Checks the vendor's signature on the raw bytes, in constant time.
   *
   * @param header - Reads one request header by its lower-case name
   */
  verifySignature: (rawBody: Buffer, header: (name: string) => string | undefined) => boolean;
  output: Schema<TOutput>;
  /**
   * The answer to a signed request for an organisation that does not exist. The
   * same as a success, so a vendor does not retry and nobody learns which
   * organisations exist.
   */
  dropped: TOutput;
  handler: (context: SignedWebhookContext) => Promise<TOutput>;
}

/** What a signed account webhook's handler gets: the same, plus the request's headers. */
export interface SignedAccountWebhookContext extends SignedWebhookContext {
  /** Reads one request header by its lower-case name, for the vendor's delivery ID. */
  header: (name: string) => string | undefined;
}

interface SignedAccountWebhookDefinition<TOutput> {
  /** Must start with /webhooks/ and must not name `:organisationId`. */
  url: string;
  bodyLimitBytes: number;
  rateLimit: RouteRateLimit;
  /** As for signedWebhookRoute: the vendor's signature on the raw bytes, in constant time. */
  verifySignature: (rawBody: Buffer, header: (name: string) => string | undefined) => boolean;
  /**
   * The organisation the signed body names: an ID we gave the vendor ourselves. Called only
   * after the signature is checked. Says where to look, never who may act: the handler must
   * still match what the event names against the organisation's own records.
   */
  organisationIn: (rawBody: Buffer) => string | null;
  output: Schema<TOutput>;
  /** The answer to a signed request that names no organisation we know. */
  dropped: TOutput;
  handler: (context: SignedAccountWebhookContext) => Promise<TOutput>;
}

interface WebhookHandshakeDefinition<TQuery, TOutput> {
  /** Must start with /webhooks/. */
  url: string;
  input: { query: Schema<TQuery> };
  output: Schema<TOutput>;
  rateLimit: RouteRateLimit;
  /** No database: a handshake proves only that we know the verify token. */
  handler: (context: { query: TQuery; requestId: string }) => Promise<TOutput>;
}

function assertWebhookPath(method: string, url: string): void {
  if (!url.startsWith(`${WEBHOOK_PATH_PREFIX}/`)) {
    throw new Error(`Webhook route ${method} ${url} must live under ${WEBHOOK_PATH_PREFIX}/.`);
  }
}

function organisationIn(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return null;
  const value: unknown = (params as Record<string, unknown>)[WEBHOOK_ORGANISATION_PARAM];
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value) ? value : null;
}

function asOrganisationId(value: string | null): string | null {
  return value !== null && OBJECT_ID_PATTERN.test(value) ? value : null;
}

interface RawBodyRoute {
  url: string;
  bodyLimitBytes: number;
  rateLimit: RouteRateLimit;
  verifySignature: (rawBody: Buffer, header: (name: string) => string | undefined) => boolean;
}

/**
 * Registers a POST that keeps the body as raw bytes and refuses a bad signature before
 * anything else runs. `afterSignature` gets the bytes only once the signature is good.
 */
function registerSignedRawBodyRoute(
  app: Parameters<RegisteredRoute>[0],
  definition: RawBodyRoute,
  afterSignature: (request: FastifyRequest, rawBody: Buffer) => Promise<unknown>,
): void {
  // Its own plugin scope, so the raw-body parser below applies to this route alone.
  void app.register((scoped, _options, done) => {
    // The signature covers the exact bytes, so the body is kept as received and never
    // parsed here. The cap stops reading at the limit.
    scoped.removeAllContentTypeParsers();
    scoped.addContentTypeParser(
      '*',
      { parseAs: 'buffer', bodyLimit: definition.bodyLimitBytes },
      (_request, body, parsed) => {
        parsed(null, body);
      },
    );
    scoped.route({
      method: 'POST',
      url: definition.url,
      bodyLimit: definition.bodyLimitBytes,
      config: { aosWebhook: true, rateLimit: definition.rateLimit },
      handler: async (request) => {
        const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
        if (!definition.verifySignature(rawBody, headerReader(request))) {
          throw new AppError('unauthenticated', 'The request signature is not valid', {
            logContext: { reason: 'webhook_signature_invalid' },
          });
        }
        return afterSignature(request, rawBody);
      },
    });
    done();
  });
}

function headerReader(request: FastifyRequest): (name: string) => string | undefined {
  return (name) => {
    const value = request.headers[name];
    return typeof value === 'string' ? value : undefined;
  };
}

/**
 * Declares a webhook a vendor signs, for one organisation named in the path.
 *
 * A suspended organisation's events run too (founder, 10 December 2026): the
 * handler stores and queues them, and the job runner holds unmarked kinds until
 * a restore, so nothing is processed or sent while it is suspended.
 *
 * @param definition - Path, body cap, signature check, output and handler
 * @returns The route, for the module's route list
 * @throws Error at start-up for a path outside /webhooks/ or without :organisationId
 */
export function signedWebhookRoute<TOutput>(
  definition: SignedWebhookDefinition<TOutput>,
): RegisteredRoute {
  assertWebhookPath('POST', definition.url);
  if (!definition.url.includes(`:${WEBHOOK_ORGANISATION_PARAM}`)) {
    throw new Error(`Webhook route ${definition.url} must name :${WEBHOOK_ORGANISATION_PARAM}.`);
  }

  return (app, { db }) => {
    registerSignedRawBodyRoute(app, definition, async (request, rawBody) => {
      const orgId = organisationIn(request.params);
      const organisation = orgId
        ? await db.directory.organisation.findUnique({
            where: { id: orgId },
            select: { id: true },
          })
        : null;
      if (!organisation) {
        request.log.warn({ code: 'webhook_unknown_organisation' }, 'webhook dropped');
        return parse(definition.output, definition.dropped);
      }
      const actor = systemActor(organisation.id);
      const output = await runWithContext({ requestId: request.id, actor }, () =>
        db.tenant.$transaction((transaction) =>
          definition.handler({
            rawBody,
            actor,
            db: transaction,
            requestId: request.id,
            log: request.log,
          }),
        ),
      );
      return parse(definition.output, output);
    });
  };
}

/**
 * Declares a webhook a vendor signs, for events about an organisation's account with us
 * (billing). A vendor such as a payment provider has one endpoint for every organisation, so
 * the organisation is not in the path: it is an ID we gave the vendor, which the vendor sends
 * back in the signed body. Only a correct signature gets as far as reading it.
 *
 * As with signedWebhookRoute, a suspended organisation's events are run: a suspended
 * organisation must still be able to pay (docs/12-platform-admin.md, "Suspension").
 *
 * @param definition - Path, body cap, signature check, where the body names the organisation, output and handler
 * @returns The route, for the module's route list
 * @throws Error at start-up for a path outside /webhooks/ or one that names :organisationId
 */
export function signedAccountWebhookRoute<TOutput>(
  definition: SignedAccountWebhookDefinition<TOutput>,
): RegisteredRoute {
  assertWebhookPath('POST', definition.url);
  if (definition.url.includes(`:${WEBHOOK_ORGANISATION_PARAM}`)) {
    throw new Error(
      `Webhook route ${definition.url} names the organisation in the signed body, not the path.`,
    );
  }

  return (app, { db }) => {
    registerSignedRawBodyRoute(app, definition, async (request, rawBody) => {
      const orgId = asOrganisationId(definition.organisationIn(rawBody));
      const organisation = orgId
        ? await db.directory.organisation.findUnique({
            where: { id: orgId },
            select: { id: true, status: true },
          })
        : null;
      if (!organisation) {
        request.log.warn({ code: 'webhook_unknown_organisation' }, 'webhook dropped');
        return parse(definition.output, definition.dropped);
      }
      const actor = systemActor(organisation.id);
      const output = await runWithContext({ requestId: request.id, actor }, () =>
        db.tenant.$transaction((transaction) =>
          definition.handler({
            rawBody,
            actor,
            db: transaction,
            requestId: request.id,
            log: request.log,
            header: headerReader(request),
          }),
        ),
      );
      return parse(definition.output, output);
    });
  };
}

/**
 * Declares a vendor's GET handshake on a webhook path, such as Meta's
 * subscription check. It reaches no data.
 *
 * @throws Error at start-up for a path outside /webhooks/
 */
export function webhookHandshakeRoute<TQuery, TOutput>(
  definition: WebhookHandshakeDefinition<TQuery, TOutput>,
): RegisteredRoute {
  assertWebhookPath('GET', definition.url);
  return (app) => {
    app.route({
      method: 'GET',
      url: definition.url,
      config: { aosWebhook: true, rateLimit: definition.rateLimit },
      handler: async (request) => {
        const { query } = parseInput<undefined, TQuery, undefined>(definition.input, request);
        const output = await runWithContext({ requestId: request.id }, () =>
          definition.handler({ query, requestId: request.id }),
        );
        return parse(definition.output, output);
      },
    });
  };
}
