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
import { STAFF_AUDIT_ACTIONS, type AdminAccounts } from '../../platform/admin-auth/admin-accounts';
import { staffInviteEmail, type EmailSender } from '../../platform/email/resend-email';
import { AppError } from '../../platform/errors';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import { listStaff } from './admin-staff.service';

export interface AdminStaffDependencies {
  adminAccounts: AdminAccounts;
  emailSender?: EmailSender;
  requireEmail?: boolean;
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
export function adminStaffRoutes({
  adminAccounts,
  emailSender,
  requireEmail,
}: AdminStaffDependencies): RegisteredRoute[] {
  const listRoute = adminRoute({
    method: 'GET',
    url: '/admin/staff',
    action: 'staff.read',
    input: { query: StaffListQuerySchema },
    output: StaffPageSchema,
    handler: ({ db, query }) => listStaff(db, query),
  });

  // Staff accounts live in platform/admin-auth, which writes each change and
  // its audit event, with the reason, in one transaction.
  const inviteRoute = adminRoute({
    method: 'POST',
    url: '/admin/staff/invite',
    action: 'staff.manage',
    input: { body: InviteStaffBodySchema },
    output: InviteStaffResultSchema,
    audit: { action: STAFF_AUDIT_ACTIONS.invite, target: staffTarget, recordedWithChange: true },
    onCommitted: emailSender
      ? async ({ body, result }) => {
          const invite = result as {
            inviteUrl?: string;
            emailStatus?: 'accepted' | 'rejected' | 'unknown';
          };
          const url = invite.inviteUrl;
          invite.inviteUrl = undefined;
          invite.emailStatus = 'unknown';
          if (url) invite.emailStatus = await emailSender.send(staffInviteEmail(body.email, url));
        }
      : undefined,
    handler: async ({ actor, body, requestId }) => {
      if (requireEmail && !emailSender) {
        throw new AppError('unavailable', 'Invitation email is not configured');
      }
      return adminAccounts.inviteStaff(
        { email: body.email, name: body.name, roles: body.roles },
        { actorStaffId: actor.staffId, reason: body.reason, requestId },
      );
    },
  });

  const changeRolesRoute = adminRoute({
    method: 'POST',
    url: '/admin/staff/:staffId/roles',
    action: 'staff.manage',
    input: { params: StaffParamsSchema, body: ChangeStaffRolesBodySchema },
    output: StaffChangeResultSchema,
    audit: {
      action: STAFF_AUDIT_ACTIONS.rolesChange,
      target: staffTarget,
      recordedWithChange: true,
    },
    handler: ({ actor, params, body, requestId }) =>
      adminAccounts.changeRoles(
        { staffId: params.staffId, roles: body.roles },
        { actorStaffId: actor.staffId, reason: body.reason, requestId },
      ),
  });

  const deactivateRoute = adminRoute({
    method: 'POST',
    url: '/admin/staff/:staffId/deactivate',
    action: 'staff.manage',
    input: { params: StaffParamsSchema, body: ReasonOnlyBodySchema },
    output: StaffChangeResultSchema,
    audit: {
      action: STAFF_AUDIT_ACTIONS.deactivate,
      target: staffTarget,
      recordedWithChange: true,
    },
    handler: ({ actor, params, body, requestId }) =>
      adminAccounts.deactivate(params.staffId, {
        actorStaffId: actor.staffId,
        reason: body.reason,
        requestId,
      }),
  });

  return [listRoute, inviteRoute, changeRolesRoute, deactivateRoute];
}
