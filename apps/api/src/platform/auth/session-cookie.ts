import type { FastifyReply, FastifyRequest } from 'fastify';

/** The cookie that carries the session token. The token is random; only its hash is stored. */
export const SESSION_COOKIE_NAME = 'aos_session';
/**
 * The name over https. Browsers accept a __Host- cookie only when it is
 * Secure, has Path=/ and no Domain, so a subdomain or a plain-http response
 * cannot plant a session cookie of its own.
 */
export const SECURE_SESSION_COOKIE_NAME = '__Host-aos_session';
const HTTPS = 'https:';
const PRODUCTION = 'production';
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
 * Whether the session cookie is Secure (and so named with __Host-): in
 * production, and wherever the web app is served over https.
 *
 * @param env - The environment name and the web app's origin
 */
export function usesSecureCookies(env: { NODE_ENV: string; WEB_ORIGIN: string }): boolean {
  return env.NODE_ENV === PRODUCTION || new URL(env.WEB_ORIGIN).protocol === HTTPS;
}

const cookieNameFor = (secure: boolean) =>
  secure ? SECURE_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;

/**
 * The session token on a request. With Secure cookies only the __Host- name
 * is read, so a planted plain-named cookie is ignored.
 *
 * @param request - The incoming request
 * @param secure - Whether cookies are Secure, from usesSecureCookies
 * @returns The token, or undefined when the browser sent none
 */
export function readSessionToken(request: FastifyRequest, secure: boolean): string | undefined {
  const token = request.cookies[cookieNameFor(secure)];
  return token === '' ? undefined : token;
}

/**
 * The session cookie for one request. HttpOnly so page scripts cannot read
 * it, SameSite=Strict so other sites cannot send it, Secure wherever the site
 * is served over https.
 *
 * @param request - The incoming request
 * @param reply - The reply the cookie is set on
 * @param secure - Mark the cookie Secure and name it __Host-; from usesSecureCookies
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
  const name = cookieNameFor(secure);
  return {
    read: () => readSessionToken(request, secure),
    write: (token, expiresAt) => {
      void reply.setCookie(name, token, { ...options, expires: expiresAt });
    },
    clear: () => {
      void reply.setCookie(name, '', { ...options, expires: EXPIRED });
    },
  };
}
