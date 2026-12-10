import type { PlatformRole } from '@aos/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AdminActor } from '../../platform/admin-auth/admin-session';
import type { Database } from '../../platform/db/database';
import { buildApp } from '../../platform/http/app';
import { createLogger } from '../../platform/logger';
import { sessionOf } from '../../test/session-actor';
import { adminSupportRoutes } from './admin-support.routes';

/**
 * The open-session route through the real admin pipeline: who may call it,
 * what it returns, and that the staff app address comes from configuration.
 */

const WEB_ORIGIN = 'http://localhost:5173';
const ADMIN_ORIGIN = 'http://localhost:5174';
const STAFF = 'dddddddddddddddddddddddd';
const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const REQUEST = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const NOW = new Date('2026-12-10T08:00:00.000Z');
const EXPIRES = new Date(NOW.getTime() + 120_000);
const URL_PATH = `/api/admin/tenants/${ORG}/support-requests/${REQUEST}/open`;
const BODY = { reason: 'Owner asked about the checklist' };

function fakeDatabase() {
  const platformAuditCreate = vi.fn().mockResolvedValue({ id: 'e1' });
  const tenantAuditCreate = vi.fn().mockResolvedValue({ id: 't1' });
  const transaction = {
    platformAuditEvent: { create: platformAuditCreate },
    supportAccessRequest: {
      findFirst: vi.fn().mockResolvedValue({
        id: REQUEST,
        status: 'approved',
        accessEndsAt: new Date(NOW.getTime() + 60 * 60_000),
        requestedByStaffId: STAFF,
      }),
    },
  };
  const db = {
    admin: {
      ...transaction,
      $transaction: vi.fn((work: (tx: typeof transaction) => Promise<unknown>) =>
        work(transaction),
      ),
    },
    adminAuth: {},
    tenant: {
      $transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) =>
        work({ auditEvent: { create: tenantAuditCreate } }),
      ),
    },
    global: {},
    directory: {},
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, platformAuditCreate };
}

const issueHandoff = vi.fn().mockResolvedValue({ code: 'ABCD-EFGH-JKMN', expiresAt: EXPIRES });

async function open(
  admin: AdminActor | null,
  options: { body?: object; headers?: Record<string, string>; db?: Database } = {},
) {
  const app = await buildApp({
    env: { WEB_ORIGIN, ADMIN_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: createLogger({ level: 'silent', pretty: false }),
    db: options.db ?? fakeDatabase().db,
    resolveSession: () => Promise.resolve(sessionOf(null)),
    resolveAdminSession: () => Promise.resolve(admin),
    routes: adminSupportRoutes({
      clock: () => NOW,
      webOrigin: WEB_ORIGIN,
      supportSessions: { issueHandoff, revokeForRequest: vi.fn() },
    }),
  });
  return app.inject({
    method: 'POST',
    url: URL_PATH,
    headers: { origin: ADMIN_ORIGIN, ...options.headers },
    payload: options.body ?? BODY,
  });
}

const adminWith = (...roles: PlatformRole[]): AdminActor => ({ staffId: STAFF, roles });

describe('POST /admin/tenants/:organisationId/support-requests/:requestId/open', () => {
  it('refuses no session', async () => {
    expect((await open(null)).statusCode).toBe(401);
  });

  it.each<PlatformRole>(['finance', 'pack_editor'])('refuses %s', async (role) => {
    const response = await open(adminWith(role));
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('refuses a missing reason without opening anything', async () => {
    issueHandoff.mockClear();
    const response = await open(adminWith('support'), { body: {} });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(issueHandoff).not.toHaveBeenCalled();
  });

  it('returns the code with the staff app sign-in address, and audits it', async () => {
    const { db, platformAuditCreate } = fakeDatabase();
    const response = await open(adminWith('support'), { db });
    expect(response.json()).toEqual({
      organisationId: ORG,
      requestId: REQUEST,
      code: 'ABCD-EFGH-JKMN',
      expiresAt: EXPIRES.toISOString(),
      signInUrl: `${WEB_ORIGIN}/support/sign-in`,
    });
    expect(platformAuditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'support.issue_code' }) as unknown,
      }),
    );
  });

  it('builds the address from configuration, never from the request’s host headers', async () => {
    const response = await open(adminWith('platform_owner'), {
      headers: {
        host: 'attacker.synthetic.invalid',
        'x-forwarded-host': 'attacker.synthetic.invalid',
        'x-forwarded-proto': 'https',
      },
    });
    expect(response.json<{ signInUrl: string }>().signInUrl).toBe(`${WEB_ORIGIN}/support/sign-in`);
  });
});
