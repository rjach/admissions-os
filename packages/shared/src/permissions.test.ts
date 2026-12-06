import { describe, expect, it } from 'vitest';
import { can, PERMISSIONS, ROLES, type Action, type Role } from './permissions';

describe('can', () => {
  it.each<[Role, Action, boolean]>([
    ['owner', 'organisation.update', true],
    ['counsellor', 'organisation.update', false],
    ['finance', 'organisation.read', true],
    ['branch_manager', 'member.read', true],
    ['branch_manager', 'member.manage', false],
    ['front_desk', 'audit.read', false],
    ['owner', 'audit.read', true],
    ['front_desk', 'session.read', true],
    ['finance', 'session.switch', true],
    ['counsellor', 'member.read', false],
  ])('%s -> %s is %s', (role, action, expected) => {
    expect(can(role, action)).toBe(expected);
  });

  it('refuses an action that is not in the matrix', () => {
    expect(can('owner', 'student.delete' as Action)).toBe(false);
  });

  it('refuses a role that does not exist', () => {
    expect(can('intern' as Role, 'organisation.read')).toBe(false);
  });

  it('lists only known roles for every action', () => {
    for (const roles of Object.values(PERMISSIONS)) {
      for (const role of roles) {
        expect(ROLES).toContain(role);
      }
    }
  });

  it('lets the owner do everything', () => {
    for (const action of Object.keys(PERMISSIONS) as Action[]) {
      expect(can('owner', action)).toBe(true);
    }
  });
});
