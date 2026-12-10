import type { PlatformRole } from '@aos/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AdminActor } from '../../platform/admin-auth/admin-session';
import type { Database } from '../../platform/db/database';
import { buildApp } from '../../platform/http/app';
import { createLogger } from '../../platform/logger';
import { sessionOf } from '../../test/session-actor';
import { adminOrganisationDataRequestRoutes } from './organisation-data.routes';

const WEB_ORIGIN = 'http://localhost:5173';
const ADMIN_ORIGIN = 'http://localhost:5174';
const FROM_ADMIN = { origin: ADMIN_ORIGIN };
const STAFF = 'dddddddddddddddddddddddd';
const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const REQUEST_A = '111111111111111111111111';
const REQUEST_B = '222222222222222222222222';
const NOW = new Date('2027-01-10T08:00:00.000Z');

const rows = [
  {
    id: REQUEST_B,
    orgId: ORG_B,
    kind: 'deletion',
    status: 'requested',
    requestedAt: new Date('2026-12-01T00:00:00.000Z'),
    dueAt: new Date('2026-12-31T00:00:00.000Z'),
    exportStorageKey: 'must not be sent',
  },
  {
    id: REQUEST_A,
    orgId: ORG_A,
    kind: 'export',
    status: 'ready',
    requestedAt: new Date('2027-01-09T00:00:00.000Z'),
    dueAt: new Date('2027-02-08T00:00:00.000Z'),
  },
];

function fakeDatabase() {
  const admin = {
    organisationDataRequest: { findMany: vi.fn().mockResolvedValue(rows) },
    organisation: {
      findMany: vi.fn().mockResolvedValue([
        { id: ORG_A, name: 'Synthetic Consultancy A' },
        { id: ORG_B, name: 'Synthetic Consultancy B' },
      ]),
    },
  };
  const db = {
    admin,
    adminAuth: {},
    tenant: {},
    global: {},
    directory: {},
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, admin };
}

async function list(admin: AdminActor | null, query = '') {
  const fake = fakeDatabase();
  const app = await buildApp({
    env: { WEB_ORIGIN, ADMIN_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: createLogger({ level: 'silent', pretty: false }),
    db: fake.db,
    resolveSession: () => Promise.resolve(sessionOf(null)),
    resolveAdminSession: () => Promise.resolve(admin),
    routes: adminOrganisationDataRequestRoutes({ clock: () => NOW }),
  });
  const response = await app.inject({
    method: 'GET',
    url: `/api/admin/organisation-data-requests${query}`,
    headers: FROM_ADMIN,
  });
  return { response, admin: fake.admin };
}

const adminWith = (...roles: PlatformRole[]): AdminActor => ({ staffId: STAFF, roles });

describe('GET /admin/organisation-data-requests', () => {
  it('refuses a request with no admin session', async () => {
    const { response } = await list(null);
    expect(response.statusCode).toBe(401);
  });

  it.each<PlatformRole>(['pack_editor', 'finance'])('refuses the %s role', async (role) => {
    const { response, admin } = await list(adminWith(role));
    expect(response.statusCode).toBe(403);
    expect(admin.organisationDataRequest.findMany).not.toHaveBeenCalled();
  });

  it.each<PlatformRole>(['platform_owner', 'support'])(
    'lists requests across organisations for %s, with status and dates only',
    async (role) => {
      const { response } = await list(adminWith(role));
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        items: [
          {
            id: REQUEST_B,
            organisationId: ORG_B,
            organisationName: 'Synthetic Consultancy B',
            kind: 'deletion',
            status: 'requested',
            requestedAt: '2026-12-01T00:00:00.000Z',
            dueAt: '2026-12-31T00:00:00.000Z',
            overdue: true,
          },
          {
            id: REQUEST_A,
            organisationId: ORG_A,
            organisationName: 'Synthetic Consultancy A',
            kind: 'export',
            status: 'ready',
            requestedAt: '2027-01-09T00:00:00.000Z',
            dueAt: '2027-02-08T00:00:00.000Z',
            overdue: false,
          },
        ],
        nextCursor: null,
      });
      expect(response.body).not.toContain('must not be sent');
    },
  );

  it('filters to one organisation, kind and status, and reads only the listed fields', async () => {
    const { admin } = await list(
      adminWith('support'),
      `?organisationId=${ORG_B}&kind=deletion&status=requested&limit=10`,
    );
    expect(admin.organisationDataRequest.findMany).toHaveBeenCalledWith({
      where: { orgId: ORG_B, kind: 'deletion', status: 'requested' },
      orderBy: { id: 'desc' },
      take: 11,
      select: {
        id: true,
        orgId: true,
        kind: true,
        status: true,
        requestedAt: true,
        dueAt: true,
      },
    });
  });

  it('refuses a malformed organisation ID without echoing it', async () => {
    const { response, admin } = await list(adminWith('support'), '?organisationId=SYNTH-ORG');
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTH-ORG');
    expect(admin.organisationDataRequest.findMany).not.toHaveBeenCalled();
  });

  it('gives a cursor when there is another page', async () => {
    const { response } = await list(adminWith('support'), '?limit=1');
    expect(response.json()).toMatchObject({ nextCursor: REQUEST_B });
  });
});
