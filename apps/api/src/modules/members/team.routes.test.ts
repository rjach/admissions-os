import { describe, expect, it } from 'vitest';
import { revokeSessionsInOrganisation } from '../../platform/auth/session';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  OTHER_MEMBER,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { memberRoutes } from './members.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');

function routesFor(fake: Fake) {
  return memberRoutes({
    clock: () => NOW,
    webOrigin: 'http://localhost:5173',
    revokeMemberSessions: (userId, orgId) =>
      revokeSessionsInOrganisation(fake.db.global, userId, orgId, NOW),
  });
}
const routes = routesFor(fakeWithMember());

describeRouteContracts(routes, [
  {
    name: 'GET /members/directory',
    method: 'GET',
    url: '/members/directory',
    action: 'member.directory',
    invalid: { url: '/members/directory?cursor=SYNTHETIC-C', echo: 'SYNTHETIC-C' },
  },
  {
    name: 'POST /members/:memberId/branches',
    method: 'POST',
    url: `/members/${RECORD}/branches`,
    action: 'member.manage',
    body: { branchIds: [BRANCH] },
    invalid: { body: { branchIds: ['SYNTHETIC-B'] }, echo: 'SYNTHETIC-B' },
    readsRecord: true,
  },
  {
    name: 'POST /members/:memberId/reassign',
    method: 'POST',
    url: `/members/${RECORD}/reassign`,
    action: 'member.manage',
    body: { toMemberId: OTHER_MEMBER },
    invalid: { body: { toMemberId: 'SYNTHETIC-M' }, echo: 'SYNTHETIC-M' },
    readsRecord: true,
  },
]);

describe('GET /members/directory', () => {
  it('lists active colleagues without their emails', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findMany?.mockResolvedValue([
      { id: ME, displayName: 'Synthetic Person', role: 'counsellor', branchIds: [BRANCH] },
    ]);
    const response = await call(routesFor(fake), fake, actorAs('front_desk'), {
      method: 'GET',
      url: '/members/directory',
    });
    expect(response.json()).toEqual({
      items: [
        {
          id: ME,
          name: 'Synthetic Person',
          role: 'counsellor',
          branchIds: [BRANCH],
          hasQualificationRecord: false,
        },
      ],
      nextCursor: null,
    });
    expect(JSON.stringify(fake.tenant.membership?.findMany?.mock.calls[0]?.[0])).toContain(
      '"status":"active"',
    );
  });

  it('says which colleagues have a degree or training on the staff register', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findMany?.mockResolvedValue([
      { id: ME, displayName: 'Synthetic Person', role: 'counsellor', branchIds: [BRANCH] },
      { id: OTHER_MEMBER, displayName: 'Synthetic Other', role: 'counsellor', branchIds: [] },
    ]);
    fake.tenant.staffQualification?.findMany?.mockResolvedValue([{ memberId: OTHER_MEMBER }]);
    const response = await call(routesFor(fake), fake, actorAs('front_desk'), {
      method: 'GET',
      url: '/members/directory',
    });
    const { items } = response.json<{ items: { id: string; hasQualificationRecord: boolean }[] }>();
    expect(items.map((item) => [item.id, item.hasQualificationRecord])).toEqual([
      [ME, false],
      [OTHER_MEMBER, true],
    ]);
  });
});

describe('POST /members/:memberId/branches', () => {
  it('refuses a closed or unknown branch', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({ id: RECORD });
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/branches`,
      body: { branchIds: [BRANCH] },
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('sets the branches and audits', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({ id: RECORD });
    fake.tenant.branch?.count?.mockResolvedValue(1);
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/branches`,
      body: { branchIds: [BRANCH, BRANCH] },
    });
    expect(response.json()).toEqual({ memberId: RECORD });
    expect(fake.tenant.membership?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { branchIds: [BRANCH] } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['member.branches_change']);
  });
});

describe('POST /members/:memberId/reassign', () => {
  const STUDENT_A = '111111111111111111111111';
  const LEAD_A = '222222222222222222222222';

  function withWork(fake: Fake, targetRole: string) {
    fake.tenant.membership?.findUnique?.mockImplementation((args: { where: { id: string } }) =>
      Promise.resolve(
        args.where.id === OTHER_MEMBER
          ? { id: OTHER_MEMBER, role: targetRole, status: 'active', branchIds: [] }
          : { id: RECORD },
      ),
    );
    fake.tenant.student?.findMany?.mockResolvedValueOnce([{ id: STUDENT_A }]);
    fake.tenant.lead?.findMany?.mockResolvedValue([{ id: LEAD_A }]);
    return fake;
  }

  it('moves students, leads and tasks, with one audit event per record', async () => {
    const fake = withWork(fakeWithMember(), 'counsellor');
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/reassign`,
      body: { toMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toEqual({
      memberId: RECORD,
      students: 1,
      leads: 1,
      tasks: 0,
      conversations: 0,
    });
    expect(fake.tenant.student?.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [STUDENT_A] } },
      data: { counsellorMemberId: OTHER_MEMBER },
    });
    expect(auditActionsOf(fake.tenant)).toEqual([
      'member.reassign_work',
      'student.assign',
      'lead.assign',
    ]);
  });

  it('refuses a target whose role cannot counsel', async () => {
    const fake = withWork(fakeWithMember(), 'finance');
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/reassign`,
      body: { toMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it('moves the leaver’s assigned conversations, with one audit event each', async () => {
    const CONVERSATION_A = '333333333333333333333333';
    const fake = withWork(fakeWithMember(), 'counsellor');
    fake.tenant.conversation?.findMany?.mockResolvedValue([{ id: CONVERSATION_A }]);
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/reassign`,
      body: { toMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toMatchObject({ conversations: 1 });
    expect(fake.tenant.conversation?.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [CONVERSATION_A] } },
      data: { assignedMemberId: OTHER_MEMBER },
    });
    expect(auditActionsOf(fake.tenant)).toContain('conversation.assign');
  });

  it('refuses a target who cannot be assigned conversations when the leaver has some', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockImplementation((args: { where: { id: string } }) =>
      Promise.resolve(
        args.where.id === OTHER_MEMBER
          ? { id: OTHER_MEMBER, role: 'documentation_officer', status: 'active', branchIds: [] }
          : { id: RECORD },
      ),
    );
    fake.tenant.conversation?.findMany?.mockResolvedValue([{ id: '333333333333333333333333' }]);
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/reassign`,
      body: { toMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.conversation?.updateMany).not.toHaveBeenCalled();
  });

  it('refuses moving work to the same person', async () => {
    const fake = fakeWithMember();
    const response = await call(routesFor(fake), fake, actorAs('owner'), {
      method: 'POST',
      url: `/members/${RECORD}/reassign`,
      body: { toMemberId: RECORD },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});
