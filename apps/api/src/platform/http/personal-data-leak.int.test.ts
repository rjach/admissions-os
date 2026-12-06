import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { captureLogs, type CapturedLogger } from '../../test/log-capture';
import { findSyntheticData, SYNTHETIC } from '../../test/synthetic';
import type { Actor } from '../context';
import { createDatabase, type Database } from '../db/database';
import { buildApp } from './app';
import { healthRoute } from './health';
import { tenantRoute } from './route';

/**
 * The Phase 1 exit test: a synthetic passport number sent every way a client
 * can send it must not appear in any log line. The app runs with the real
 * pipeline, the real database and the production logger at its most verbose level.
 */

let app: FastifyInstance;
let db: Database;
let logs: CapturedLogger;

const WEB_ORIGIN = 'http://localhost:5173';

const studentInput = z.strictObject({ passportNumber: z.string().length(9) });

const echoRoute = tenantRoute({
  method: 'POST',
  url: '/students/check',
  action: 'organisation.read',
  input: { body: studentInput },
  output: z.object({ ok: z.boolean() }),
  audit: { action: 'student.check', resource: () => ({ type: 'student', id: 'none' }) },
  handler: () => Promise.resolve({ ok: true }),
});

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  const organisation = await db.global.organisation.create({
    data: { name: 'Synthetic leak test', slug: `leak-${Date.now().toString()}`, countryCode: 'NP' },
    select: { id: true },
  });
  const actor: Actor = {
    userId: '0123456789abcdef01234567',
    orgId: organisation.id,
    role: 'owner',
    branchIds: [],
  };
  logs = captureLogs('trace');
  app = await buildApp({
    env: { WEB_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: logs.logger,
    db,
    resolveSession: () => Promise.resolve(actor),
    routes: [healthRoute, echoRoute],
  });
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

const passport = SYNTHETIC.passportNumber;

describe('a passport number never reaches the logs', () => {
  it.each([
    ['in the query string', { method: 'GET', url: `/api/health?passport=${passport}` }],
    ['in the path of an unknown route', { method: 'GET', url: `/api/students/${passport}` }],
    ['in a header', { method: 'GET', url: '/api/health', headers: { 'x-passport': passport } }],
    ['in a cookie', { method: 'GET', url: '/api/health', headers: { cookie: `p=${passport}` } }],
    [
      'in a body that fails validation',
      {
        method: 'POST',
        url: '/api/students/check',
        headers: { origin: WEB_ORIGIN },
        payload: { passportNumber: passport },
      },
    ],
    [
      'in an unknown body field',
      {
        method: 'POST',
        url: '/api/students/check',
        headers: { origin: WEB_ORIGIN },
        payload: { other: passport },
      },
    ],
    [
      'in a body that is not JSON',
      {
        method: 'POST',
        url: '/api/students/check',
        payload: `{"passportNumber": "${passport}"`,
        headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      },
    ],
  ] as const)('when sent %s', async (_where, request) => {
    logs.lines.length = 0;
    const response = await app.inject(request);
    expect(findSyntheticData(response.body)).toBeUndefined();
    expect(logs.lines.length).toBeGreaterThan(0);
    expect(findSyntheticData(logs.lines.join('\n'))).toBeUndefined();
  });
});
