import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Database } from '../db/database';
import { buildApp } from '../http/app';
import { publicRoute } from '../http/route';
import { createLogger } from '../logger';
import {
  SECURE_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  usesSecureCookies,
} from './session-cookie';

const WEB_ORIGIN = 'http://localhost:5173';
const expiresAt = new Date('2030-01-01T00:00:00Z');

const writeRoute = publicRoute({
  method: 'POST',
  url: '/write',
  output: z.object({ previous: z.string().nullable() }),
  handler: ({ sessionCookie }) => {
    const previous = sessionCookie.read() ?? null;
    sessionCookie.write('synthetic-token', expiresAt);
    return Promise.resolve({ previous });
  },
});

const clearRoute = publicRoute({
  method: 'POST',
  url: '/clear',
  output: z.object({}),
  handler: ({ sessionCookie }) => {
    sessionCookie.clear();
    return Promise.resolve({});
  },
});

async function appIn(nodeEnv: 'production' | 'development', webOrigin = WEB_ORIGIN) {
  return buildApp({
    env: { WEB_ORIGIN: webOrigin, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: nodeEnv },
    logger: createLogger({ level: 'silent', pretty: false }),
    db: {} as Database,
    resolveSession: () => Promise.resolve(null),
    routes: [writeRoute, clearRoute],
  });
}

describe('session cookie', () => {
  it('is HttpOnly, SameSite=Strict, Secure, __Host- and site-wide in production', async () => {
    const app = await appIn('production');
    const response = await app.inject({
      method: 'POST',
      url: '/api/write',
      headers: { origin: WEB_ORIGIN },
    });
    expect(response.cookies).toEqual([
      {
        name: SECURE_SESSION_COOKIE_NAME,
        value: 'synthetic-token',
        httpOnly: true,
        sameSite: 'Strict',
        secure: true,
        path: '/',
        expires: expiresAt,
      },
    ]);
  });

  it('is not Secure in development, where the stack runs over plain http', async () => {
    const app = await appIn('development');
    const response = await app.inject({
      method: 'POST',
      url: '/api/write',
      headers: { origin: WEB_ORIGIN },
    });
    expect(response.cookies[0]?.secure).toBeUndefined();
  });

  it('is Secure and __Host- whenever the web app is served over https', async () => {
    const httpsOrigin = 'https://app.synthetic.invalid';
    const app = await appIn('development', httpsOrigin);
    const response = await app.inject({
      method: 'POST',
      url: '/api/write',
      headers: { origin: httpsOrigin },
    });
    expect(response.cookies[0]).toMatchObject({ name: SECURE_SESSION_COOKIE_NAME, secure: true });
  });

  it('ignores a plain-named cookie when cookies are Secure', async () => {
    const app = await appIn('production');
    const response = await app.inject({
      method: 'POST',
      url: '/api/write',
      headers: { origin: WEB_ORIGIN },
      cookies: { [SESSION_COOKIE_NAME]: 'planted-token' },
    });
    expect(response.json()).toEqual({ previous: null });
  });

  it.each([
    ['production over http', 'production', 'http://localhost:5173', true],
    ['development over https', 'development', 'https://app.synthetic.invalid', true],
    ['development over http', 'development', 'http://localhost:5173', false],
    ['test over http', 'test', 'http://localhost:5173', false],
  ] as const)('decides Secure for %s', (_case, nodeEnv, webOrigin, secure) => {
    expect(usesSecureCookies({ NODE_ENV: nodeEnv, WEB_ORIGIN: webOrigin })).toBe(secure);
  });

  it('reads the token the browser sent', async () => {
    const app = await appIn('development');
    const response = await app.inject({
      method: 'POST',
      url: '/api/write',
      headers: { origin: WEB_ORIGIN },
      cookies: { [SESSION_COOKIE_NAME]: 'sent-token' },
    });
    expect(response.json()).toEqual({ previous: 'sent-token' });
  });

  it('is cleared with an expiry in the past', async () => {
    const app = await appIn('development');
    const response = await app.inject({
      method: 'POST',
      url: '/api/clear',
      headers: { origin: WEB_ORIGIN },
    });
    const cleared = response.cookies[0];
    expect(cleared?.name).toBe(SESSION_COOKIE_NAME);
    expect(cleared?.value).toBe('');
    expect((cleared?.expires ?? new Date()).getTime()).toBeLessThan(Date.now());
  });
});
