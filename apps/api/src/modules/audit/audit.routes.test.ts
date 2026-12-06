import { PERMISSIONS, ROLES, type Role } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../platform/context';
import { appWith, fakeDatabase } from '../../test/fake-app';
import { auditRoutes } from './audit.routes';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const PERSON = 'bbbbbbbbbbbbbbbbbbbbbbbb';

const actorWithRole = (role: Role): Actor => ({ userId: PERSON, orgId: ORG, role, branchIds: [] });

async function listAs(actor: Actor | null) {
  const { db } = fakeDatabase();
  const app = await appWith(auditRoutes(), actor, db);
  return app.inject({ method: 'GET', url: '/api/audit-events' });
}

describe('GET /audit-events', () => {
  it('refuses a request with no session', async () => {
    expect((await listAs(null)).statusCode).toBe(401);
  });

  const allowed: readonly Role[] = PERMISSIONS['audit.read'];
  const rolesWithoutAccess = ROLES.filter((role) => !allowed.includes(role));

  it.each(rolesWithoutAccess)('refuses %s, a role the matrix does not list', async (role) => {
    const response = await listAs(actorWithRole(role));
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});
