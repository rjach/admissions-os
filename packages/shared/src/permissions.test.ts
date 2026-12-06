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
    ['finance', 'member.directory', true],
    ['front_desk', 'lead.create', true],
    ['documentation_officer', 'lead.read', false],
    ['finance', 'lead.update', false],
    ['branch_manager', 'lead.assign', true],
    ['counsellor', 'lead.assign', false],
    ['counsellor', 'lead.convert', true],
    ['front_desk', 'lead.convert', false],
    ['documentation_officer', 'student.read', true],
    ['finance', 'student.read', false],
    ['front_desk', 'student.read', false],
    ['counsellor', 'student.create', true],
    ['documentation_officer', 'student.create', false],
    ['documentation_officer', 'student.update', true],
    ['finance', 'student.update', false],
    ['branch_manager', 'student.assign', true],
    ['counsellor', 'student.assign', false],
    ['documentation_officer', 'student.stage_change', true],
    ['front_desk', 'student.stage_change', false],
    ['counsellor', 'student.reveal_sensitive', true],
    ['finance', 'student.reveal_sensitive', false],
    ['counsellor', 'student.search', true],
    ['front_desk', 'student.search', false],
    ['documentation_officer', 'note.create', true],
    ['finance', 'note.create', false],
    ['finance', 'task.read', true],
    ['front_desk', 'task.create', true],
    ['finance', 'task.update', true],
    ['front_desk', 'today.read', true],
    ['branch_manager', 'dashboard.read', true],
    ['counsellor', 'dashboard.read', false],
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
