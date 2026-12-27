import type { PlatformRole } from '@aos/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { usesSecureCookies } from '../auth/session-cookie';
import { createToken, hashToken } from '../auth/tokens';
import type { AdminAuthDb, AdminAuthTransaction } from '../db/admin-client';

/**
 * Admin portal sessions (docs/12-platform-admin.md, security controls 1 and 2).
 * Their own table, their own cookie and their own timeouts. A customer session
 * token is never looked up here, and this cookie is never read by a customer route.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Admins are signed out after this long without a request. */
export const ADMIN_IDLE_TIMEOUT_MS = 30 * MINUTE_MS;
/** Admins sign in again after this long, active or not. */
export const ADMIN_ABSOLUTE_LIFETIME_MS = 12 * HOUR_MS;
/** Between the password and the two-factor code. */
export const ADMIN_PENDING_SESSION_LIFETIME_MS = 10 * MINUTE_MS;
// Activity is recorded at most once a minute, so reads do not each become a write.
const LAST_SEEN_RESOLUTION_MS = MINUTE_MS;

/** Over plain http (local only) the browser refuses the `__Host-` prefix, so the name changes with it. */
export const ADMIN_COOKIE_NAME = 'aos_admin_session';
export const SECURE_ADMIN_COOKIE_NAME = '__Host-aos_admin_session';
const COOKIE_PATH = '/';
const EXPIRED = new Date(0);

// Prisma on MongoDB: `{ revokedAt: null }` misses a field never written (L-003).
const NOT_REVOKED = [{ revokedAt: { isSet: false } }, { revokedAt: null }];

/** Who is acting in the admin portal. Built from the session and staff record, never from input. */
export interface AdminActor {
  staffId: string;
  roles: PlatformRole[];
}

export type AdminSessionResolver = (request: FastifyRequest) => Promise<AdminActor | null>;

/** What an admin sign-in route may do with the admin cookie, and nothing more. */
export interface AdminCookie {
  read(): string | undefined;
  write(token: string, expiresAt: Date): void;
  clear(): void;
}

/**
 * Whether the admin cookie is Secure (and so named with __Host-): by the staff
 * cookie's rule, applied to the admin portal's own origin.
 *
 * @param env - The environment name and the admin portal's origin
 */
export function usesSecureAdminCookies(env: { NODE_ENV: string; ADMIN_ORIGIN: string }): boolean {
  return usesSecureCookies({ NODE_ENV: env.NODE_ENV, WEB_ORIGIN: env.ADMIN_ORIGIN });
}

/** @param secure - From usesSecureAdminCookies */
export function adminCookieName(secure: boolean): string {
  return secure ? SECURE_ADMIN_COOKIE_NAME : ADMIN_COOKIE_NAME;
}

function readAdminToken(request: FastifyRequest, secure: boolean): string | undefined {
  const token = request.cookies[adminCookieName(secure)];
  return token === '' ? undefined : token;
}

/**
 * The admin cookie for one request: HttpOnly, SameSite=Strict, and Secure with
 * the `__Host-` prefix wherever the portal is served over https, so no other
 * host or path can set or read it.
 */
export function adminCookieFor(
  request: FastifyRequest,
  reply: FastifyReply,
  secure: boolean,
): AdminCookie {
  const name = adminCookieName(secure);
  const options = {
    httpOnly: true,
    sameSite: 'strict' as const,
    path: COOKIE_PATH,
    ...(secure ? { secure: true } : {}),
  };
  return {
    read: () => readAdminToken(request, secure),
    write: (token, expiresAt) => {
      void reply.setCookie(name, token, { ...options, expires: expiresAt });
    },
    clear: () => {
      void reply.setCookie(name, '', { ...options, expires: EXPIRED });
    },
  };
}

const SESSION_FIELDS = {
  id: true,
  staffId: true,
  twoFactorVerifiedAt: true,
  enrolmentStartedAt: true,
  lastSeenAt: true,
  expiresAt: true,
  revokedAt: true,
} as const;

export interface StoredAdminSession {
  id: string;
  staffId: string;
  twoFactorVerifiedAt: Date | null;
  /** Set once, when this pending session created a TOTP secret. */
  enrolmentStartedAt: Date | null;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** @returns false when the session is revoked, past its expiry, or idle for 30 minutes */
export function adminSessionIsUsable(session: StoredAdminSession, now: Date): boolean {
  if (session.revokedAt) return false;
  if (session.expiresAt.getTime() <= now.getTime()) return false;
  return now.getTime() - session.lastSeenAt.getTime() < ADMIN_IDLE_TIMEOUT_MS;
}

/**
 * The admin session for a cookie token, if it can still be used.
 *
 * @returns The session, or null when the token is unknown, revoked, expired or idle
 */
export async function findUsableAdminSession(
  adminAuth: AdminAuthDb,
  token: string | undefined,
  now: Date,
): Promise<StoredAdminSession | null> {
  if (!token) return null;
  const session = await adminAuth.platformSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: SESSION_FIELDS,
  });
  return session && adminSessionIsUsable(session, now) ? session : null;
}

/**
 * Starts a session after a correct password. It reaches nothing until
 * two-factor is verified, and it expires in minutes.
 */
export async function startPendingAdminSession(
  adminAuth: AdminAuthDb,
  staffId: string,
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createToken();
  const expiresAt = new Date(now.getTime() + ADMIN_PENDING_SESSION_LIFETIME_MS);
  await adminAuth.platformSession.create({
    data: { staffId, tokenHash: hashToken(token), lastSeenAt: now, expiresAt },
    select: { id: true },
  });
  return { token, expiresAt };
}

/**
 * Marks two-factor done and replaces the token, so a token seen before
 * two-factor is worth nothing after it.
 */
export async function completeAdminTwoFactor(
  adminAuth: Pick<AdminAuthDb, 'platformSession'> | Pick<AdminAuthTransaction, 'platformSession'>,
  sessionId: string,
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createToken();
  const expiresAt = new Date(now.getTime() + ADMIN_ABSOLUTE_LIFETIME_MS);
  await adminAuth.platformSession.update({
    where: { id: sessionId },
    data: { tokenHash: hashToken(token), twoFactorVerifiedAt: now, lastSeenAt: now, expiresAt },
    select: { id: true },
  });
  return { token, expiresAt };
}

/**
 * Ends every session of one member of staff. Used on deactivation and role change.
 *
 * @returns How many sessions were ended
 */
export async function revokeAdminSessions(
  adminAuth: AdminAuthDb | AdminAuthTransaction,
  staffId: string,
  now: Date,
): Promise<number> {
  const result = await adminAuth.platformSession.updateMany({
    where: { staffId, OR: NOT_REVOKED },
    data: { revokedAt: now },
  });
  return result.count;
}

/**
 * The resolver the admin pipeline calls on every admin request. A request
 * acts as someone only when the session is live, two-factor is done, and the
 * staff record is active right now, so a deactivation or role change takes
 * effect on the next request.
 *
 * @param adminAuth - The admin auth client
 * @param clock - The current time
 * @param secure - Which cookie name to read
 */
export function createAdminSessionResolver(
  adminAuth: AdminAuthDb,
  clock: () => Date,
  secure: boolean,
): AdminSessionResolver {
  return async (request) => {
    const now = clock();
    const session = await findUsableAdminSession(adminAuth, readAdminToken(request, secure), now);
    if (!session?.twoFactorVerifiedAt) return null;
    const staff = await adminAuth.platformStaff.findUnique({
      where: { id: session.staffId },
      select: { id: true, roles: true, status: true, totpEnabledAt: true },
    });
    if (staff?.status !== 'active' || !staff.totpEnabledAt) return null;

    if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS) {
      await adminAuth.platformSession.update({
        where: { id: session.id },
        data: { lastSeenAt: now },
        select: { id: true },
      });
    }
    return { staffId: staff.id, roles: staff.roles };
  };
}
