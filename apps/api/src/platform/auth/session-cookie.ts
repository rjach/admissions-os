import type { FastifyReply, FastifyRequest } from 'fastify';

/** The cookie that carries the session token. The token is random; only its hash is stored. */
export const SESSION_COOKIE_NAME = 'aos_session';
const COOKIE_PATH = '/';
const EXPIRED = new Date(0);

/** What a route handler may do with the session cookie, and nothing more. */
export interface SessionCookie {
  /** The token the browser sent, if any. */
  read(): string | undefined;
  write(token: string, expiresAt: Date): void;
  clear(): void;
}

/**
 * The session token on a request.
 *
 * @param request - The incoming request
 * @returns The token, or undefined when the browser sent none
 */
export function readSessionToken(request: FastifyRequest): string | undefined {
  const token = request.cookies[SESSION_COOKIE_NAME];
  return token === '' ? undefined : token;
}

/**
 * The session cookie for one request. HttpOnly so page scripts cannot read
 * it, SameSite=Strict so other sites cannot send it, Secure wherever the site
 * is served over https.
 *
 * @param request - The incoming request
 * @param reply - The reply the cookie is set on
 * @param secure - Mark the cookie Secure; true in production
 */
export function sessionCookieFor(
  request: FastifyRequest,
  reply: FastifyReply,
  secure: boolean,
): SessionCookie {
  const options = {
    httpOnly: true,
    sameSite: 'strict' as const,
    path: COOKIE_PATH,
    ...(secure ? { secure: true } : {}),
  };
  return {
    read: () => readSessionToken(request),
    write: (token, expiresAt) => {
      void reply.setCookie(SESSION_COOKIE_NAME, token, { ...options, expires: expiresAt });
    },
    clear: () => {
      void reply.setCookie(SESSION_COOKIE_NAME, '', { ...options, expires: EXPIRED });
    },
  };
}
