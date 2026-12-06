import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Database } from '../db/database';
import { createLogger } from '../logger';
import { buildApp } from './app';
import { publicRoute } from './route';

const WEB_ORIGIN = 'http://localhost:5173';

const changeRoute = publicRoute({
  method: 'POST',
  url: '/change',
  output: z.object({ changed: z.boolean() }),
  handler: () => Promise.resolve({ changed: true }),
});

const readRoute = publicRoute({
  method: 'GET',
  url: '/read',
  output: z.object({ read: z.boolean() }),
  handler: () => Promise.resolve({ read: true }),
});

async function app() {
  return buildApp({
    env: { WEB_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: createLogger({ level: 'silent', pretty: false }),
    db: {} as Database,
    resolveSession: () => Promise.resolve(null),
    routes: [changeRoute, readRoute],
  });
}

afterEach(() => vi.restoreAllMocks());

describe('cross-site request refusal', () => {
  it('accepts a change from the web app origin', async () => {
    const response = await (
      await app()
    ).inject({ method: 'POST', url: '/api/change', headers: { origin: WEB_ORIGIN } });
    expect(response.json()).toEqual({ changed: true });
  });

  it('refuses a change from another origin', async () => {
    const response = await (
      await app()
    ).inject({ method: 'POST', url: '/api/change', headers: { origin: 'https://evil.invalid' } });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('refuses a change with no origin and no referer', async () => {
    const response = await (await app()).inject({ method: 'POST', url: '/api/change' });
    expect(response.statusCode).toBe(403);
  });

  it('refuses a change with Origin: null, as a sandboxed frame sends', async () => {
    const response = await (
      await app()
    ).inject({ method: 'POST', url: '/api/change', headers: { origin: 'null' } });
    expect(response.statusCode).toBe(403);
  });

  it('refuses Origin: null even with a referer from the web app', async () => {
    const response = await (
      await app()
    ).inject({
      method: 'POST',
      url: '/api/change',
      headers: { origin: 'null', referer: `${WEB_ORIGIN}/team` },
    });
    expect(response.statusCode).toBe(403);
  });

  it('accepts a change with no origin but a referer from the web app', async () => {
    const response = await (
      await app()
    ).inject({
      method: 'POST',
      url: '/api/change',
      headers: { referer: `${WEB_ORIGIN}/team` },
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses a change with a referer from another site', async () => {
    const response = await (
      await app()
    ).inject({
      method: 'POST',
      url: '/api/change',
      headers: { referer: 'https://evil.invalid/page' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses a change whose origin only starts with the web app origin', async () => {
    const response = await (
      await app()
    ).inject({
      method: 'POST',
      url: '/api/change',
      headers: { origin: `${WEB_ORIGIN}.evil.invalid` },
    });
    expect(response.statusCode).toBe(403);
  });

  it('lets a read through with no origin', async () => {
    const response = await (await app()).inject({ method: 'GET', url: '/api/read' });
    expect(response.json()).toEqual({ read: true });
  });
});
