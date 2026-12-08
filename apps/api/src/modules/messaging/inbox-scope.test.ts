import { describe, expect, it } from 'vitest';
import type { Role } from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { actorAs, BRANCH, ME, RECORD } from '../../test/route-contract';
import { conversationScope, loadVisibleConversation, UNASSIGNED } from './inbox-scope';

const CHANNEL = '777777777777777777777777';
const STUDENT = '888888888888888888888888';
const LEAD = '999999999999999999999999';

function setUp() {
  const fake = flexibleFakeDatabase();
  fake.tenant.channelAccount?.findMany?.mockResolvedValue([{ id: CHANNEL }]);
  fake.tenant.student?.findMany?.mockResolvedValue([{ id: STUDENT }]);
  fake.tenant.lead?.findMany?.mockResolvedValue([{ id: LEAD }]);
  return { fake, db: fake.tenant as unknown as TenantTransaction };
}

const scopeFor = (role: Role, branchIds: string[] = [BRANCH]) => {
  const { fake, db } = setUp();
  return {
    fake,
    scope: conversationScope(db, { actor: actorAs(role, branchIds), memberId: ME }),
  };
};

describe('conversationScope', () => {
  it('lets the owner see every conversation', async () => {
    await expect(scopeFor('owner').scope).resolves.toEqual({});
  });

  it.each(['branch_manager', 'front_desk'] as const)(
    'limits a %s to their offices’ numbers and conversations assigned to them',
    async (role) => {
      const { fake, scope } = scopeFor(role);
      expect(await scope).toEqual({
        OR: [{ assignedMemberId: ME }, { channelAccountId: { in: [CHANNEL] } }],
      });
      expect(fake.tenant.channelAccount?.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { branchId: { in: [BRANCH] } } }),
      );
    },
  );

  it('limits a counsellor to their own, the unassigned on their offices’ numbers, and their students’ and leads’', async () => {
    const { fake, scope } = scopeFor('counsellor');
    expect(await scope).toEqual({
      OR: [
        { assignedMemberId: ME },
        { AND: [UNASSIGNED, { channelAccountId: { in: [CHANNEL] } }] },
        { studentId: { in: [STUDENT] } },
        { leadId: { in: [LEAD] } },
      ],
    });
    expect(fake.tenant.student?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { counsellorMemberId: ME } }),
    );
    expect(fake.tenant.lead?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerMemberId: ME } }),
    );
  });

  it('reads no numbers for a person with no office', async () => {
    const { fake, scope } = scopeFor('branch_manager', []);
    expect(await scope).toEqual({
      OR: [{ assignedMemberId: ME }, { channelAccountId: { in: [] } }],
    });
    expect(fake.tenant.channelAccount?.findMany).not.toHaveBeenCalled();
  });

  it('limits a documentation officer to conversations linked to students in their offices', async () => {
    const { fake, scope } = scopeFor('documentation_officer');
    expect(await scope).toEqual({ studentId: { in: [STUDENT] } });
    expect(fake.tenant.student?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { branchId: { in: [BRANCH] } } }),
    );
    expect(fake.tenant.channelAccount?.findMany).not.toHaveBeenCalled();
    expect(fake.tenant.lead?.findMany).not.toHaveBeenCalled();
  });

  it('gives a documentation officer with no office nothing, without reading students', async () => {
    const { fake, scope } = scopeFor('documentation_officer', []);
    expect(await scope).toEqual({ studentId: { in: [] } });
    expect(fake.tenant.student?.findMany).not.toHaveBeenCalled();
  });

  it('gives finance nothing', async () => {
    expect(await scopeFor('finance').scope).toEqual({ id: { in: [] } });
  });
});

describe('loadVisibleConversation', () => {
  it('combines the ID with the scope', async () => {
    const { fake, db } = setUp();
    fake.tenant.conversation?.findFirst?.mockResolvedValue({ id: RECORD });
    await loadVisibleConversation(db, { actor: actorAs('owner'), memberId: ME }, RECORD);
    expect(fake.tenant.conversation?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{ id: RECORD }, {}] } }),
    );
  });

  it('answers not_found outside the scope', async () => {
    const { db } = setUp();
    await expect(
      loadVisibleConversation(db, { actor: actorAs('counsellor'), memberId: ME }, RECORD),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
