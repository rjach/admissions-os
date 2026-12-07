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
    ['counsellor', 'provider.read', true],
    ['finance', 'provider.read', false],
    ['branch_manager', 'provider.manage', true],
    ['counsellor', 'provider.manage', false],
    ['documentation_officer', 'application.read', true],
    ['front_desk', 'application.read', false],
    ['counsellor', 'application.create', true],
    ['documentation_officer', 'application.create', false],
    ['documentation_officer', 'application.update', true],
    ['finance', 'application.update', false],
    ['documentation_officer', 'application.stage_change', true],
    ['front_desk', 'application.stage_change', false],
    ['counsellor', 'application.pack_read', true],
    ['finance', 'application.pack_read', false],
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
    ['counsellor', 'document.read', true],
    ['finance', 'document.read', false],
    ['documentation_officer', 'document.upload', true],
    ['front_desk', 'document.upload', false],
    ['counsellor', 'document.download', true],
    ['finance', 'document.download', false],
    ['documentation_officer', 'document.review', true],
    ['counsellor', 'document.review', false],
    ['counsellor', 'checklist.generate', true],
    ['finance', 'checklist.generate', false],
    ['documentation_officer', 'checklist.manage', true],
    ['counsellor', 'checklist.manage', false],
    ['documentation_officer', 'checklist.reveal_facts', true],
    ['front_desk', 'checklist.reveal_facts', false],
    ['branch_manager', 'review.read', true],
    ['counsellor', 'review.read', false],
    ['documentation_officer', 'file.approve', true],
    ['counsellor', 'file.approve', false],
    ['front_desk', 'template.read', true],
    ['owner', 'template.manage', true],
    ['branch_manager', 'template.manage', false],
    ['documentation_officer', 'agreement.read', true],
    ['finance', 'agreement.read', false],
    ['documentation_officer', 'document_ai.read', true],
    ['branch_manager', 'document_ai.read', true],
    ['counsellor', 'document_ai.read', false],
    ['finance', 'document_ai.read', false],
    ['documentation_officer', 'document_ai.run', true],
    ['branch_manager', 'document_ai.run', true],
    ['counsellor', 'document_ai.run', false],
    ['front_desk', 'document_ai.run', false],
    ['documentation_officer', 'document_ai.reveal', true],
    ['counsellor', 'document_ai.reveal', false],
    ['finance', 'document_ai.reveal', false],
    ['documentation_officer', 'finding.decide', true],
    ['branch_manager', 'finding.decide', true],
    ['counsellor', 'finding.decide', false],
    ['front_desk', 'finding.decide', false],
    ['counsellor', 'noc.manage', true],
    ['finance', 'noc.manage', false],
    ['documentation_officer', 'visa.read', true],
    ['front_desk', 'visa.read', false],
    ['finance', 'visa.read', false],
    ['counsellor', 'visa.update', true],
    ['finance', 'visa.update', false],
    ['counsellor', 'visa.stage_change', true],
    ['front_desk', 'visa.stage_change', false],
    ['documentation_officer', 'visa.sign_off', true],
    ['branch_manager', 'visa.sign_off', true],
    ['counsellor', 'visa.sign_off', false],
    ['counsellor', 'visa.reveal_sensitive', true],
    ['finance', 'visa.reveal_sensitive', false],
    ['counsellor', 'funds_worksheet.read', true],
    ['finance', 'funds_worksheet.read', false],
    ['documentation_officer', 'funds_worksheet.write', true],
    ['front_desk', 'funds_worksheet.write', false],
    ['counsellor', 'agreement.manage', true],
    ['documentation_officer', 'agreement.manage', false],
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
