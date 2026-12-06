import { describe, expect, it } from 'vitest';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
} from '../../test/route-contract';
import { homeRoutes } from './home.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const routes = homeRoutes({ clock: () => NOW });

describeRouteContracts(routes, [
  { name: 'GET /today', method: 'GET', url: '/today', action: 'today.read' },
  { name: 'GET /dashboard', method: 'GET', url: '/dashboard', action: 'dashboard.read' },
]);

describe('GET /today', () => {
  it('looks seven days ahead at the caller’s own work', async () => {
    const fake = fakeWithMember();
    fake.tenant.task?.count?.mockResolvedValue(2);
    const response = await call(routes, fake, actorAs('documentation_officer'), {
      method: 'GET',
      url: '/today',
    });
    expect(response.json()).toEqual({
      until: '2026-12-13T10:00:00.000Z',
      tasks: { total: 2, items: [] },
      followUps: { total: 0, items: [] },
      filesWaitingOnMe: { total: 0, items: [] },
    });
    expect(JSON.stringify(fake.tenant.task?.findMany?.mock.calls[0]?.[0])).toContain(
      `"assigneeMemberId":"${ME}"`,
    );
    expect(JSON.stringify(fake.tenant.student?.findMany?.mock.calls[0]?.[0])).toContain(
      `"documentationOfficerMemberId":"${ME}","stage":"documents"`,
    );
  });
});

describe('GET /dashboard', () => {
  it('counts only a branch manager’s branches and names nobody', async () => {
    const fake = fakeWithMember();
    fake.tenant.student?.groupBy?.mockResolvedValue([
      { branchId: BRANCH, stage: 'documents', _count: { _all: 4 } },
    ]);
    fake.tenant.branch?.findMany?.mockResolvedValue([{ id: BRANCH, name: 'Synthetic branch' }]);
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'GET',
      url: '/dashboard',
    });
    expect(response.json()).toEqual({
      branches: [{ id: BRANCH, name: 'Synthetic branch' }],
      students: [{ branchId: BRANCH, stage: 'documents', count: 4 }],
      leads: [],
    });
    expect(fake.tenant.student?.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { branchId: { in: [BRANCH] } } }),
    );
  });
});
