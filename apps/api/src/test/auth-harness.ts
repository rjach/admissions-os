import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Logger } from 'pino';
import type { AiGatewayDeps } from '../modules/ai';
import { inviteMember } from '../modules/members';
import type { WhatsAppSetup } from '../modules/messaging';
import { createSessionResolver, type SessionResolver } from '../platform/auth/session';
import { SESSION_COOKIE_NAME } from '../platform/auth/session-cookie';
import { totpAt } from '../platform/auth/totp';
import { runWithContext } from '../platform/context';
import type { Database } from '../platform/db/database';
import { buildApp } from '../platform/http/app';
import { createLogger } from '../platform/logger';
import { createRoutes, type StudentPortalSetup } from '../routes';
import { createFakeStorage, fakeScanner } from './fake-storage';
import { loadPackLibrary } from '../platform/packs/load-packs';
import type { DocumentStorage } from '../platform/storage/storage';

export const WEB_ORIGIN = 'http://localhost:5173';
export const FROM_WEB_APP = { origin: WEB_ORIGIN };
export const PORTAL_ORIGIN = 'http://localhost:5175';
export const FROM_PORTAL = { origin: PORTAL_ORIGIN };
export const SYNTHETIC_PASSWORD = 'synthetic-password-000';
const TOTP_STEP_MS = 30_000;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A clock the test moves by hand, so TOTP steps and lockouts are deterministic. */
export class TestClock {
  private current = new Date();
  now = (): Date => this.current;
  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
  /** Moves past the current TOTP step, so a new code is not a replay. */
  nextTotpStep(): void {
    this.advance(TOTP_STEP_MS);
  }
}

export function uniqueSuffix(): string {
  return `${Date.now().toString()}-${randomBytes(4).toString('hex')}`;
}

/** The repository's country packs, as the server loads them. */
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../packs', import.meta.url));

/**
 * What the document routes need in a test: a fake store (or the test's own),
 * the fake scanner, the logger and the repository's packs.
 */
export async function documentTestDependencies(
  logger: Logger,
  storage: DocumentStorage = createFakeStorage().storage,
) {
  return { storage, scan: fakeScanner, logger, packs: await loadPackLibrary(PACKS_DIRECTORY) };
}

/**
 * The real app, routes and session resolver on a real database. Storage is an
 * in-memory fake unless the test passes its own, and the scanner is the fake one.
 */
export async function buildAuthApp(
  db: Database,
  clock: TestClock,
  options: {
    logger?: Logger;
    resolveSession?: SessionResolver;
    storage?: DocumentStorage;
    /** The key sealed fields are derived from, for a test that seeds sealed rows itself. */
    encryptionKey?: Buffer;
    /** The AI gateway, for tests of AI reading with a fake provider. */
    ai?: AiGatewayDeps;
    /** The student portal. Default: served at PORTAL_ORIGIN, plain cookies, no code sender. */
    portal?: StudentPortalSetup;
    /** WhatsApp. Default: off. */
    whatsApp?: WhatsAppSetup;
  } = {},
): Promise<FastifyInstance> {
  const logger = options.logger ?? createLogger({ level: 'silent', pretty: false });
  return buildApp({
    env: { WEB_ORIGIN, PORTAL_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger,
    db,
    resolveSession: options.resolveSession ?? createSessionResolver(db, clock.now, false),
    routes: createRoutes({
      db,
      ...(await documentTestDependencies(logger, options.storage)),
      clock: clock.now,
      encryptionKey: options.encryptionKey ?? randomBytes(32),
      checkPasswordBreached: () => Promise.resolve(false),
      webOrigin: WEB_ORIGIN,
      ...(options.ai ? { ai: options.ai } : {}),
      portal: options.portal ?? { origin: PORTAL_ORIGIN, secureCookies: false, sendCode: null },
      ...(options.whatsApp ? { whatsApp: options.whatsApp } : {}),
    }),
  });
}

export async function createOrganisation(db: Database, label: string): Promise<string> {
  const organisation = await db.global.organisation.create({
    data: { name: `Synthetic ${label}`, slug: `${label}-${uniqueSuffix()}`, countryCode: 'NP' },
    select: { id: true },
  });
  return organisation.id;
}

/** An owner invite, made the way the dev seed makes it (there is no owner yet to make it). */
export async function inviteOwner(
  db: Database,
  orgId: string,
  email: string,
  now: Date,
): Promise<string> {
  const actor = {
    userId: '0123456789abcdef01234567',
    orgId,
    role: 'owner' as const,
    branchIds: [],
  };
  const invite = await runWithContext({ requestId: 'test-seed', actor }, () =>
    db.tenant.$transaction((transaction) =>
      inviteMember(
        transaction,
        db.directory,
        { orgId, userId: null },
        { email, name: 'Synthetic Owner', role: 'owner', branchIds: [] },
        { now, webOrigin: WEB_ORIGIN },
      ),
    ),
  );
  return invite.inviteUrl;
}

export function tokenFromInviteUrl(inviteUrl: string): string {
  return inviteUrl.slice(inviteUrl.indexOf('#token=') + '#token='.length);
}

export function sessionCookieFrom(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((candidate) => candidate.name === SESSION_COOKIE_NAME);
  if (!cookie?.value)
    throw new Error(`No session cookie in a ${String(response.statusCode)} response`);
  return `${SESSION_COOKIE_NAME}=${cookie.value}`;
}

export function base32Decode(text: string): Buffer {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of text) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

export function post(
  app: FastifyInstance,
  url: string,
  payload: Record<string, unknown> | undefined,
  cookie?: string,
  remoteAddress?: string,
) {
  return app.inject({
    method: 'POST',
    url: `/api${url}`,
    headers: cookie ? { ...FROM_WEB_APP, cookie } : FROM_WEB_APP,
    ...(payload ? { payload } : {}),
    ...(remoteAddress ? { remoteAddress } : {}),
  });
}

export function get(app: FastifyInstance, url: string, cookie?: string) {
  return app.inject({
    method: 'GET',
    url: `/api${url}`,
    ...(cookie ? { headers: { cookie } } : {}),
  });
}

export interface SignedIn {
  cookie: string;
  totpSecret: Buffer;
}

/**
 * Accepts an invite as a new person, then enrols an authenticator and confirms
 * it in the pending session the acceptance started.
 */
export async function acceptAndEnrol(
  app: FastifyInstance,
  clock: TestClock,
  inviteUrl: string,
  /** For a file that signs in many people: its own address keeps the per-address limit apart. */
  remoteAddress?: string,
): Promise<SignedIn> {
  const accepted = await post(
    app,
    '/auth/accept-invite',
    {
      token: tokenFromInviteUrl(inviteUrl),
      name: 'Synthetic Person',
      password: SYNTHETIC_PASSWORD,
    },
    undefined,
    remoteAddress,
  );
  if (accepted.statusCode !== 200) throw new Error(`accept-invite: ${accepted.body}`);
  const pending = sessionCookieFrom(accepted);
  const enrolment = await post(app, '/auth/two-factor/enrol', undefined, pending, remoteAddress);
  const totpSecret = base32Decode(enrolment.json<{ secret: string }>().secret);
  const confirmed = await post(
    app,
    '/auth/two-factor/enrol/confirm',
    { code: totpAt(totpSecret, clock.now()) },
    pending,
    remoteAddress,
  );
  return { cookie: sessionCookieFrom(confirmed), totpSecret };
}
