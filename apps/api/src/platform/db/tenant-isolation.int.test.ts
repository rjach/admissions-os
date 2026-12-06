import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext, TenantContextMissingError, type Actor } from '../context';
import { createDatabase, type Database } from './database';
import { TenantScopeError } from './tenant-scope';

/**
 * The tenant guard against the real query engine. Organisation A works inside
 * its own context and tries every operation on organisation B's rows. Each
 * attempt must see nothing, change nothing, or be refused.
 */

let db: Database;
let orgA: string;
let orgB: string;
let branchOfB: string;

function actorIn(orgId: string): Actor {
  return { userId: '0123456789abcdef01234567', orgId, role: 'owner', branchIds: [] };
}

function asOrg<TResult>(orgId: string, work: () => Promise<TResult>): Promise<TResult> {
  return runWithContext({ requestId: 'isolation-test', actor: actorIn(orgId) }, work);
}

async function createOrganisation(slug: string): Promise<string> {
  const organisation = await db.global.organisation.create({
    data: { name: `Synthetic ${slug}`, slug, countryCode: 'NP' },
    select: { id: true },
  });
  return organisation.id;
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  orgA = await createOrganisation(`isolation-a-${Date.now().toString()}`);
  orgB = await createOrganisation(`isolation-b-${Date.now().toString()}`);
  await asOrg(orgA, () => db.tenant.branch.create({ data: { orgId: orgA, name: 'Shared name' } }));
  const branch = await asOrg(orgB, () =>
    db.tenant.branch.create({ data: { orgId: orgB, name: 'Shared name' }, select: { id: true } }),
  );
  branchOfB = branch.id;
});

afterAll(async () => {
  await db.disconnect();
});

async function branchOfBStillExists(): Promise<boolean> {
  const branch = await asOrg(orgB, () =>
    db.tenant.branch.findUnique({ where: { id: branchOfB }, select: { name: true } }),
  );
  return branch?.name === 'Shared name';
}

describe('organisation A cannot read organisation B', () => {
  it('lists only its own branches', async () => {
    const branches = await asOrg(orgA, () =>
      db.tenant.branch.findMany({ select: { orgId: true } }),
    );
    expect(branches).toEqual([{ orgId: orgA }]);
  });

  it('gets nothing when it asks for B’s branch by id', async () => {
    const branch = await asOrg(orgA, () =>
      db.tenant.branch.findUnique({ where: { id: branchOfB } }),
    );
    expect(branch).toBeNull();
  });

  it('gets nothing when it filters for B’s organisation explicitly', async () => {
    await expect(
      asOrg(orgA, () => db.tenant.branch.findFirst({ where: { orgId: orgB } })),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('counts only its own rows', async () => {
    const count = await asOrg(orgA, () => db.tenant.branch.count());
    expect(count).toBe(1);
  });

  it('aggregates only its own rows', async () => {
    const result = await asOrg(orgA, () => db.tenant.branch.aggregate({ _count: { _all: true } }));
    expect(result._count._all).toBe(1);
  });

  it('groups only its own rows', async () => {
    const groups = await asOrg(orgA, () =>
      db.tenant.branch.groupBy({ by: ['orgId'], _count: { _all: true } }),
    );
    expect(groups).toEqual([{ orgId: orgA, _count: { _all: 1 } }]);
  });
});

describe('organisation A cannot change organisation B', () => {
  it('cannot update B’s branch by id', async () => {
    await expect(
      asOrg(orgA, () =>
        db.tenant.branch.update({ where: { id: branchOfB }, data: { name: 'Taken over' } }),
      ),
    ).rejects.toThrow();
    expect(await branchOfBStillExists()).toBe(true);
  });

  it('updates none of B’s branches with updateMany', async () => {
    const result = await asOrg(orgA, () =>
      db.tenant.branch.updateMany({ where: { id: branchOfB }, data: { name: 'Taken over' } }),
    );
    expect(result.count).toBe(0);
    expect(await branchOfBStillExists()).toBe(true);
  });

  it('cannot delete B’s branch by id', async () => {
    await expect(
      asOrg(orgA, () => db.tenant.branch.delete({ where: { id: branchOfB } })),
    ).rejects.toThrow();
    expect(await branchOfBStillExists()).toBe(true);
  });

  it('deletes none of B’s branches with deleteMany', async () => {
    const result = await asOrg(orgA, () =>
      db.tenant.branch.deleteMany({ where: { id: branchOfB } }),
    );
    expect(result.count).toBe(0);
    expect(await branchOfBStillExists()).toBe(true);
  });

  it('creates a new row in its own organisation when it upserts on B’s id', async () => {
    await asOrg(orgA, () =>
      db.tenant.branch.upsert({
        where: { id: branchOfB },
        create: { orgId: orgA, name: 'Upserted' },
        update: { name: 'Taken over' },
      }),
    );
    expect(await branchOfBStillExists()).toBe(true);
    const upserted = await asOrg(orgA, () =>
      db.tenant.branch.findFirst({ where: { name: 'Upserted' }, select: { orgId: true } }),
    );
    expect(upserted).toEqual({ orgId: orgA });
  });

  it('cannot create a row in B', async () => {
    await expect(
      asOrg(orgA, () => db.tenant.branch.create({ data: { orgId: orgB, name: 'Planted' } })),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('cannot move its own row to B', async () => {
    await expect(
      asOrg(orgA, () =>
        db.tenant.branch.updateMany({ where: { name: 'Upserted' }, data: { orgId: orgB } }),
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('cannot plant a row in B with createMany', async () => {
    await expect(
      asOrg(orgA, () =>
        db.tenant.branch.createMany({
          data: [
            { orgId: orgA, name: 'Mine' },
            { orgId: orgB, name: 'Planted' },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });
});

describe('work with no organisation', () => {
  it('reads nothing outside a tenant context', async () => {
    await expect(db.tenant.branch.findMany()).rejects.toBeInstanceOf(TenantContextMissingError);
  });

  it('cannot reach tenant data through the global client', async () => {
    const globalClient = db.global as unknown as {
      branch: { findMany: () => Promise<unknown> };
    };
    await expect(globalClient.branch.findMany()).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('cannot reach global models through the tenant client', async () => {
    await expect(asOrg(orgA, () => db.tenant.organisation.findMany())).rejects.toBeInstanceOf(
      TenantScopeError,
    );
  });

  it('runs a transaction entirely inside the organisation', async () => {
    const names = await asOrg(orgA, () =>
      db.tenant.$transaction(async (transaction) => {
        await transaction.branch.create({ data: { orgId: orgA, name: 'In transaction' } });
        return transaction.branch.findMany({ select: { orgId: true } });
      }),
    );
    expect(names.every((branch) => branch.orgId === orgA)).toBe(true);
  });
});

describe('sessions and credentials are reachable only through the global client', () => {
  it('the tenant client refuses sessions', async () => {
    const tenantClient = db.tenant as unknown as {
      session: { findMany: () => Promise<unknown> };
    };
    await expect(asOrg(orgA, () => tenantClient.session.findMany())).rejects.toBeInstanceOf(
      TenantScopeError,
    );
  });

  it('the directory refuses sessions', async () => {
    const directory = db.directory as unknown as {
      session: { findMany: (args: unknown) => Promise<unknown> };
    };
    await expect(directory.session.findMany({ select: { id: true } })).rejects.toBeInstanceOf(
      TenantScopeError,
    );
  });

  it('the directory refuses a password hash', async () => {
    const directory = db.directory as unknown as {
      user: { findMany: (args: unknown) => Promise<unknown> };
    };
    await expect(
      directory.user.findMany({ select: { passwordHash: true }, take: 1 }),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('the directory reads organisation names', async () => {
    const organisation = await db.directory.organisation.findUnique({
      where: { id: orgA },
      select: { id: true, name: true },
    });
    expect(organisation?.id).toBe(orgA);
  });

  it('the global client, held only by platform/auth, reaches sessions', async () => {
    await expect(db.global.session.count()).resolves.toBeGreaterThanOrEqual(0);
  });
});

describe('the directory writes only the organisation in the request context', () => {
  let personOfB: string;
  const email = `directory-${Date.now().toString()}@synthetic.invalid`;

  beforeAll(async () => {
    const created = await asOrg(orgB, () =>
      db.directory.user.create({
        data: { email, membershipOrgIds: [orgB], createdByOrgId: orgB },
        select: { id: true },
      }),
    );
    personOfB = created.id;
  });

  async function personOfBAsStored() {
    return db.global.user.findUnique({
      where: { id: personOfB },
      select: { email: true, membershipOrgIds: true, createdByOrgId: true },
    });
  }

  it('refuses to change a person’s email, and the email stays', async () => {
    await expect(
      asOrg(orgA, () =>
        db.directory.user.update({
          where: { id: personOfB },
          data: { email: 'taken-over@synthetic.invalid' },
          select: { id: true },
        }),
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect((await personOfBAsStored())?.email).toBe(email);
  });

  it('refuses to add another organisation, or to replace the list', async () => {
    await expect(
      asOrg(orgA, () =>
        db.directory.user.update({
          where: { id: personOfB },
          data: { membershipOrgIds: { push: orgB } },
          select: { id: true },
        }),
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
    await expect(
      asOrg(orgA, () =>
        db.directory.user.update({
          where: { id: personOfB },
          data: { membershipOrgIds: { set: [orgA] } },
          select: { id: true },
        }),
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect((await personOfBAsStored())?.membershipOrgIds).toEqual([orgB]);
  });

  it('refuses a write outside a tenant context', async () => {
    await expect(
      db.directory.user.update({
        where: { id: personOfB },
        data: { membershipOrgIds: { push: orgA } },
        select: { id: true },
      }),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('adds the actor’s own organisation and changes nothing else', async () => {
    await asOrg(orgA, () =>
      db.directory.user.update({
        where: { id: personOfB },
        data: { membershipOrgIds: { push: orgA } },
        select: { id: true },
      }),
    );
    expect(await personOfBAsStored()).toEqual({
      email,
      membershipOrgIds: [orgB, orgA],
      createdByOrgId: orgB,
    });
  });
});
