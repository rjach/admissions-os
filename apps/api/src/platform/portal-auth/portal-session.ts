import type { FastifyReply, FastifyRequest } from 'fastify';
import { usesSecureCookies } from '../auth/session-cookie';
import { createToken, hashToken, tokenHashesMatch } from '../auth/tokens';
import { runWithContext, type StudentActor } from '../context';
import type { Database, TenantTransaction } from '../db/database';
import { formatPortalToken, parsePortalToken } from './portal-token';

/**
 * Student portal sessions (founder's decision, area 8; docs/08-security-soc2.md).
 * A tenant model, `PortalSession`, so no global model is needed: the cookie
 * `<orgId>.<sessionId>.<secret>` says which organisation to look in, and the
 * lookup runs inside that organisation's tenant scope. Only the secret's
 * SHA-256 is stored. Never read by a staff route; the staff cookie is never read here.
 */

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Students are signed out after this long without a request. */
export const PORTAL_IDLE_TIMEOUT_MS = 30 * MINUTE_MS;
/** Students sign in again after this long, active or not. */
export const PORTAL_ABSOLUTE_LIFETIME_MS = 7 * DAY_MS;
// Activity is recorded at most once a minute, so reads do not each become a write.
const LAST_SEEN_RESOLUTION_MS = MINUTE_MS;

/** Over plain http (local only) the browser refuses the `__Host-` prefix, so the name changes with it. */
export const PORTAL_COOKIE_NAME = 'aos_portal';
export const SECURE_PORTAL_COOKIE_NAME = '__Host-aos_portal';
const COOKIE_PATH = '/';
const EXPIRED = new Date(0);

// Sign-in steps read portal records before anyone is known. The tenant client
// needs an actor to scope by, so these lookups run as a student actor with
// these placeholder IDs. Nothing reads them: services take the IDs they act on as arguments.
const NOBODY_YET = '000000000000000000000000';

// Prisma on MongoDB: `{ revokedAt: null }` misses a field never written (L-003).
const NOT_REVOKED = [{ revokedAt: { isSet: false } }, { revokedAt: null }];

export type PortalSessionResolver = (request: FastifyRequest) => Promise<StudentActor | null>;

/** What a portal route may do with the portal cookie, and nothing more. */
export interface PortalCookie {
  read(): string | undefined;
  write(token: string, expiresAt: Date): void;
  clear(): void;
}

/**
 * Whether the portal cookie is Secure (and so named with __Host-): by the staff
 * cookie's rule, applied to the portal's own origin.
 *
 * @param env - The environment name and the portal's origin (the web app's when unset)
 */
export function usesSecurePortalCookies(env: {
  NODE_ENV: string;
  PORTAL_ORIGIN?: string | undefined;
  WEB_ORIGIN: string;
}): boolean {
  return usesSecureCookies({
    NODE_ENV: env.NODE_ENV,
    WEB_ORIGIN: env.PORTAL_ORIGIN ?? env.WEB_ORIGIN,
  });
}

/** @param secure - From usesSecurePortalCookies */
export function portalCookieName(secure: boolean): string {
  return secure ? SECURE_PORTAL_COOKIE_NAME : PORTAL_COOKIE_NAME;
}

function readPortalToken(request: FastifyRequest, secure: boolean): string | undefined {
  const token = request.cookies[portalCookieName(secure)];
  return token === '' ? undefined : token;
}

/**
 * The portal cookie for one request: HttpOnly, SameSite=Strict like the staff
 * cookie, and Secure with the `__Host-` prefix wherever the portal is served over https.
 */
export function portalCookieFor(
  request: FastifyRequest,
  reply: FastifyReply,
  secure: boolean,
): PortalCookie {
  const name = portalCookieName(secure);
  const options = {
    httpOnly: true,
    sameSite: 'strict' as const,
    path: COOKIE_PATH,
    ...(secure ? { secure: true } : {}),
  };
  return {
    read: () => readPortalToken(request, secure),
    write: (token, expiresAt) => {
      void reply.setCookie(name, token, { ...options, expires: expiresAt });
    },
    clear: () => {
      void reply.setCookie(name, '', { ...options, expires: EXPIRED });
    },
  };
}

/**
 * Runs a portal sign-in step's tenant work inside one organisation, before
 * the student is known. Every tenant query inside is limited to `orgId`.
 *
 * @param orgId - From a portal token or the sign-in link: where to look, nothing more
 * @param requestId - For logs
 * @param work - Asynchronous work, awaited inside the context (L-001)
 */
export function runInPortalOrganisation<TResult>(
  orgId: string,
  requestId: string,
  work: () => Promise<TResult>,
): Promise<TResult> {
  const student: StudentActor = {
    kind: 'student',
    portalAccountId: NOBODY_YET,
    studentId: NOBODY_YET,
    orgId,
  };
  return runWithContext({ requestId, student }, work);
}

export interface StoredPortalSession {
  id: string;
  portalAccountId: string;
  studentId: string;
  secretHash: string;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** @returns false when the session is revoked, past its expiry, or idle for 30 minutes */
export function portalSessionIsUsable(session: StoredPortalSession, now: Date): boolean {
  if (session.revokedAt) return false;
  if (session.expiresAt.getTime() <= now.getTime()) return false;
  return now.getTime() - session.lastSeenAt.getTime() < PORTAL_IDLE_TIMEOUT_MS;
}

/**
 * Starts a session for an account that just proved its email with a code.
 * Runs inside the account's organisation.
 *
 * @returns The cookie value and its expiry. Only the secret's hash is stored
 */
export async function startPortalSession(
  db: TenantTransaction,
  account: { orgId: string; accountId: string; studentId: string },
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const secret = createToken();
  const expiresAt = new Date(now.getTime() + PORTAL_ABSOLUTE_LIFETIME_MS);
  const session = await db.portalSession.create({
    data: {
      orgId: account.orgId,
      portalAccountId: account.accountId,
      studentId: account.studentId,
      secretHash: hashToken(secret),
      lastSeenAt: now,
      expiresAt,
    },
    select: { id: true },
  });
  const token = formatPortalToken({ orgId: account.orgId, recordId: session.id, secret });
  return { token, expiresAt };
}

/**
 * Ends every session of one portal account. Used when staff disable it.
 *
 * @returns How many sessions were ended
 */
export async function revokePortalSessions(
  db: TenantTransaction,
  portalAccountId: string,
  now: Date,
): Promise<number> {
  const result = await db.portalSession.updateMany({
    where: { portalAccountId, OR: NOT_REVOKED },
    data: { revokedAt: now },
  });
  return result.count;
}

const SESSION_FIELDS = {
  id: true,
  portalAccountId: true,
  studentId: true,
  secretHash: true,
  lastSeenAt: true,
  expiresAt: true,
  revokedAt: true,
} as const;

/**
 * The usable session a cookie value names. Call inside the organisation the
 * value names (runInPortalOrganisation).
 *
 * @returns The session, or null when the value is malformed, unknown, wrong, revoked, expired or idle
 */
export async function findUsablePortalSession(
  db: TenantTransaction,
  token: string | undefined,
  now: Date,
): Promise<StoredPortalSession | null> {
  const parsed = parsePortalToken(token);
  if (!parsed) return null;
  const session = await db.portalSession.findUnique({
    where: { id: parsed.recordId },
    select: SESSION_FIELDS,
  });
  if (!session) return null;
  if (!tokenHashesMatch(session.secretHash, hashToken(parsed.secret))) return null;
  return portalSessionIsUsable(session, now) ? session : null;
}

/**
 * The resolver the portal pipeline calls on every portal request. A request
 * acts as a student only when the session is live and the account is active
 * right now, so disabling an account takes effect on the next request even
 * if a session escaped revocation.
 *
 * @param db - The database; only its tenant client is used, inside the cookie's organisation
 * @param clock - The current time
 * @param secure - Which cookie name to read
 */
export function createPortalSessionResolver(
  db: Pick<Database, 'tenant'>,
  clock: () => Date,
  secure: boolean,
): PortalSessionResolver {
  return async (request) => {
    const token = readPortalToken(request, secure);
    const parsed = parsePortalToken(token);
    if (!parsed) return null;
    const now = clock();
    return runInPortalOrganisation(parsed.orgId, request.id, async () => {
      const session = await findUsablePortalSession(db.tenant, token, now);
      if (!session) return null;
      const account = await db.tenant.portalAccount.findUnique({
        where: { id: session.portalAccountId },
        select: { status: true, studentId: true },
      });
      if (account?.status !== 'active' || account.studentId !== session.studentId) return null;
      if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS) {
        await db.tenant.portalSession.update({
          where: { id: session.id },
          data: { lastSeenAt: now },
          select: { id: true },
        });
      }
      return {
        kind: 'student' as const,
        portalAccountId: session.portalAccountId,
        studentId: session.studentId,
        orgId: parsed.orgId,
      };
    });
  };
}
