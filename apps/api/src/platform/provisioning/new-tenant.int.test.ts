import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { inviteMember } from '../../modules/members';
import { createOrganisation, uniqueSuffix, WEB_ORIGIN } from '../../test/auth-harness';
import { PLATFORM_SUPPORT_ACTOR_ID, supportActor } from '../audit/audit';
import { runWithContext } from '../context';
import { createDatabase, type Database } from '../db/database';
import { createNewTenantProvisioning, type ProvisionNewTenant } from './new-tenant';

/**
 * The tenant side of a new organisation, on a real MongoDB: its first branch
 * and the owner's invite, written as Admissions OS support. It is the only
 * way the admin portal writes into a tenant, so it refuses any organisation
 * that already has members.
 */

let db: Database;
let provisionNewTenant: ProvisionNewTenant;

beforeAll(() => {
  db = createDatabase(inject('databaseUrl'));
  provisionNewTenant = createNewTenantProvisioning({
    db,
    inviteOwner: inviteMember,
    webOrigin: WEB_ORIGIN,
  });
});

afterAll(async () => {
  await db.disconnect();
});

const setUpFor = (label: string) => ({
  branchName: 'Main branch',
  ownerName: 'Synthetic Owner',
  ownerEmail: `owner-${label}-${uniqueSuffix()}@synthetic.invalid`,
});

const now = () => new Date();

function inTenant<TResult>(orgId: string, work: () => Promise<TResult>): Promise<TResult> {
  return runWithContext({ requestId: 'provisioning-test', actor: supportActor(orgId) }, work);
}

describe('provisionNewTenant', () => {
  it('writes the first branch, the owner invite and both audit events as support', async () => {
    const orgId = await createOrganisation(db, 'provision-new');
    const { inviteUrl } = await provisionNewTenant(orgId, setUpFor('provision-new'), {
      requestId: 'provision-request',
      now: now(),
    });
    expect(inviteUrl.startsWith(`${WEB_ORIGIN}/accept-invite#token=`)).toBe(true);

    const [branches, members, events] = await inTenant(orgId, () =>
      Promise.all([
        db.tenant.branch.findMany({ select: { name: true } }),
        db.tenant.membership.findMany({ select: { role: true, status: true } }),
        db.tenant.auditEvent.findMany({
          orderBy: { occurredAt: 'asc' },
          select: { action: true, actorKind: true, actorUserId: true, requestId: true },
        }),
      ]),
    );
    expect(branches).toEqual([{ name: 'Main branch' }]);
    expect(members).toEqual([{ role: 'owner', status: 'invited' }]);
    const support = {
      actorKind: 'platform_support',
      actorUserId: PLATFORM_SUPPORT_ACTOR_ID,
      requestId: 'provision-request',
    };
    expect(events).toEqual([
      { action: 'branch.create', ...support },
      { action: 'member.invite', ...support },
    ]);
  });

  it('refuses an organisation that already has members, and writes nothing', async () => {
    const orgId = await createOrganisation(db, 'provision-twice');
    await provisionNewTenant(orgId, setUpFor('provision-twice'), {
      requestId: 'first',
      now: now(),
    });
    await expect(
      provisionNewTenant(
        orgId,
        { ...setUpFor('provision-twice'), branchName: 'Second branch' },
        { requestId: 'second', now: now() },
      ),
    ).rejects.toMatchObject({ code: 'conflict' });

    const [branches, memberCount] = await inTenant(orgId, () =>
      Promise.all([
        db.tenant.branch.findMany({ select: { name: true } }),
        db.tenant.membership.count(),
      ]),
    );
    expect(branches).toEqual([{ name: 'Main branch' }]);
    expect(memberCount).toBe(1);
  });
});
