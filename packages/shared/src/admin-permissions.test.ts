import { describe, expect, it } from 'vitest';
import {
  ADMIN_PERMISSIONS,
  canAdmin,
  PLATFORM_ROLES,
  type AdminAction,
  type PlatformRole,
} from './admin-permissions';
import { ROLES } from './permissions';

describe('canAdmin', () => {
  it.each<[PlatformRole, AdminAction, boolean]>([
    ['support', 'tenant.read', true],
    ['support', 'organisation_data_request.read', true],
    ['platform_owner', 'organisation_data_request.read', true],
    ['finance', 'organisation_data_request.read', false],
    ['pack_editor', 'organisation_data_request.read', false],
    ['support', 'tenant.create', false],
    ['support', 'flag.manage', true],
    ['support', 'plan.change', false],
    ['finance', 'plan.change', true],
    ['finance', 'plan.extend_pilot', true],
    ['finance', 'plan.custom_price', false],
    ['finance', 'flag.manage', false],
    ['finance', 'staff.manage', false],
    ['pack_editor', 'tenant.read', false],
    ['pack_editor', 'admin_session.read', true],
    ['support', 'admin_audit.read', false],
    ['platform_owner', 'plan.custom_price', true],
    ['platform_owner', 'staff.manage', true],
    ['finance', 'tenant.suspend', true],
    ['support', 'tenant.suspend', false],
    ['pack_editor', 'tenant.suspend', false],
    ['support', 'support_access.read', true],
    ['support', 'support_access.manage', true],
    ['finance', 'support_access.read', false],
    ['finance', 'support_access.manage', false],
    ['pack_editor', 'support_access.manage', false],
    ['finance', 'billing.read', true],
    ['finance', 'billing.manage', true],
    ['finance', 'fiscal_year.start', true],
    ['support', 'billing.read', false],
    ['support', 'billing.manage', false],
    ['support', 'fiscal_year.start', false],
    ['pack_editor', 'billing.manage', false],
  ])('%s -> %s is %s', (role, action, expected) => {
    expect(canAdmin([role], action)).toBe(expected);
  });

  it('allows an action when any one of several roles allows it', () => {
    expect(canAdmin(['pack_editor', 'finance'], 'plan.change')).toBe(true);
  });

  it('refuses everything to a person with no roles', () => {
    for (const action of Object.keys(ADMIN_PERMISSIONS) as AdminAction[]) {
      expect(canAdmin([], action)).toBe(false);
    }
  });

  it('refuses an action that is not in the matrix', () => {
    expect(canAdmin(['platform_owner'], 'student.read' as AdminAction)).toBe(false);
  });

  it.each(ROLES.filter((role) => !(PLATFORM_ROLES as readonly string[]).includes(role)))(
    'refuses the customer role %s passed as a platform role',
    (role) => {
      for (const action of Object.keys(ADMIN_PERMISSIONS) as AdminAction[]) {
        expect(canAdmin([role as PlatformRole], action)).toBe(false);
      }
    },
  );

  it('lets the platform owner do everything', () => {
    for (const action of Object.keys(ADMIN_PERMISSIONS) as AdminAction[]) {
      expect(canAdmin(['platform_owner'], action)).toBe(true);
    }
  });
});
