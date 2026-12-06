import {
  ChangeStaffRolesBodySchema,
  InviteStaffBodySchema,
  InviteStaffResultSchema,
  ReasonOnlyBodySchema,
  StaffChangeResultSchema,
  StaffListQuerySchema,
  StaffPageSchema,
  StaffParamsSchema,
} from '@aos/shared';
import type { AdminAccounts } from '../../platform/admin-auth/admin-accounts';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import { listStaff } from './admin-staff.service';

export interface AdminStaffDependencies {
  adminAccounts: AdminAccounts;
}

const staffTarget = (result: { staffId: string }) => ({
  type: 'platform_staff',
  id: result.staffId,
});

/**
 * The admin users page: list, invite, change roles, deactivate.
 *
 * @param dependencies - The admin account service, which owns credentials and sessions
 * @returns The routes, for routes.ts
 */
export function adminStaffRoutes({ adminAccounts }: AdminStaffDependencies): RegisteredRoute[] {
  const listRoute = adminRoute({
    method: 'GET',
    url: '/admin/staff',
    action: 'staff.read',
    input: { query: StaffListQuerySchema },
    output: StaffPageSchema,
    handler: ({ db, query }) => listStaff(db, query),
  });

  const inviteRoute = adminRoute({
    method: 'POST',
    url: '/admin/staff/invite',
    action: 'staff.manage',
    input: { body: InviteStaffBodySchema },
    output: InviteStaffResultSchema,
    audit: { action: 'staff.invite', target: staffTarget },
    handler: ({ body }) =>
      adminAccounts.inviteStaff({ email: body.email, name: body.name, roles: body.roles }),
  });

  const changeRolesRoute = adminRoute({
    method: 'POST',
    url: '/admin/staff/:staffId/roles',
    action: 'staff.manage',
    input: { params: StaffParamsSchema, body: ChangeStaffRolesBodySchema },
    output: StaffChangeResultSchema,
    audit: { action: 'staff.roles_change', target: staffTarget },
    handler: ({ actor, params, body }) =>
      adminAccounts.changeRoles(actor.staffId, { staffId: params.staffId, roles: body.roles }),
  });

  const deactivateRoute = adminRoute({
    method: 'POST',
    url: '/admin/staff/:staffId/deactivate',
    action: 'staff.manage',
    input: { params: StaffParamsSchema, body: ReasonOnlyBodySchema },
    output: StaffChangeResultSchema,
    audit: { action: 'staff.deactivate', target: staffTarget },
    handler: ({ actor, params }) => adminAccounts.deactivate(actor.staffId, params.staffId),
  });

  return [listRoute, inviteRoute, changeRolesRoute, deactivateRoute];
}
