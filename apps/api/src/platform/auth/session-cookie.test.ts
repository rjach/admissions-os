import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Database } from '../db/database';
import { buildApp } from '../http/app';
import { publicRoute } from '../http/route';
import { createLogger } from '../logger';
import { SESSION_COOKIE_NAME } from './session-cookie';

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

async function appIn(nodeEnv: 'production' | 'development') {
  return buildApp({
    env: { WEB_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: nodeEnv },
    logger: createLogger({ level: 'silent', pretty: false }),
    db: {} as Database,
    resolveSession: () => Promise.resolve(null),
    routes: [writeRoute, clearRoute],
  });
}

describe('session cookie', () => {
  it('is HttpOnly, SameSite=Strict, Secure and site-wide in production', async () => {
    const app = await appIn('production');
    const response = await app.inject({
      method: 'POST',
      url: '/api/write',
      headers: { origin: WEB_ORIGIN },
    });
    expect(response.cookies).toEqual([
      {
        name: SESSION_COOKIE_NAME,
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
