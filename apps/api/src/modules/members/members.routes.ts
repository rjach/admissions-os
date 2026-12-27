import {
  ChangeMemberRoleBodySchema,
  InviteMemberBodySchema,
  InviteMemberResultSchema,
  MemberChangeResultSchema,
  MemberDirectoryEntrySchema,
  MemberParamsSchema,
  MemberSchema,
  ReassignWorkBodySchema,
  ReassignWorkResultSchema,
  SetMemberBranchesBodySchema,
  PageQuerySchema,
  pageOf,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import type { EmailSender } from '../../platform/email/resend-email';
import { staffInviteEmail } from '../../platform/email/resend-email';
import { enqueueTenantEmail } from '../../platform/email/email-outbox';
import type { FieldKey } from '../../platform/field-encryption';
import { AppError } from '../../platform/errors';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import {
  type RevokeMemberSessions,
  changeMemberRole,
  deactivateMember,
  invitationFrom,
  inviteMember,
  listMembers,
} from './members.service';
import { listMemberDirectory, reassignMemberWork, setMemberBranches } from './team.service';

export interface MemberDependencies {
  clock: Clock;
  /** Invite links point at the web app. */
  webOrigin: string;
  revokeMemberSessions: RevokeMemberSessions;
  emailSender?: EmailSender;
  fieldKey?: FieldKey;
  requireEmail?: boolean;
}

const memberResource = (result: { memberId: string }) => ({
  type: 'member',
  id: result.memberId,
});

/**
 * The team routes: list, invite, change role, deactivate.
 *
 * @param dependencies - Clock, web app origin and session revocation
 * @returns The routes, for routes.ts
 */
export function memberRoutes(dependencies: MemberDependencies): RegisteredRoute[] {
  const { clock, webOrigin, revokeMemberSessions, emailSender, requireEmail } = dependencies;

  const listRoute = tenantRoute({
    method: 'GET',
    url: '/members',
    action: 'member.read',
    input: { query: PageQuerySchema },
    output: pageOf(MemberSchema),
    handler: ({ db, directory, query }) => listMembers(db, directory, query),
  });

  const inviteRoute = tenantRoute({
    method: 'POST',
    url: '/members/invite',
    action: 'member.manage',
    input: { body: InviteMemberBodySchema },
    output: InviteMemberResultSchema,
    audit: { action: 'member.invite', resource: memberResource },
    onInTransaction: emailSender
      ? async ({ db, actor, body, result }) => {
          const invite = result as {
            inviteUrl?: string;
            emailStatus?: 'queued' | 'accepted' | 'rejected' | 'unknown';
          };
          const url = invite.inviteUrl;
          if (url) {
            if (!dependencies.fieldKey)
              throw new Error('Email outbox encryption is not configured.');
            await enqueueTenantEmail(
              db,
              dependencies.fieldKey,
              actor.orgId,
              staffInviteEmail(body.email, url),
            );
            invite.inviteUrl = undefined;
            invite.emailStatus = 'queued';
          }
        }
      : undefined,
    handler: ({ db, directory, actor, body }) => {
      if (requireEmail && !emailSender) {
        throw new AppError('unavailable', 'Invitation email is not configured');
      }
      return inviteMember(
        db,
        directory,
        { orgId: actor.orgId, userId: actor.userId },
        invitationFrom(body),
        { now: clock(), webOrigin },
      );
    },
  });

  const changeRoleRoute = tenantRoute({
    method: 'POST',
    url: '/members/:memberId/role',
    action: 'member.manage',
    input: { params: MemberParamsSchema, body: ChangeMemberRoleBodySchema },
    output: MemberChangeResultSchema,
    audit: { action: 'member.role_change', resource: memberResource },
    handler: ({ db, actor, params, body }) =>
      changeMemberRole(db, revokeMemberSessions, actor, {
        memberId: params.memberId,
        role: body.role,
      }),
  });

  const deactivateRoute = tenantRoute({
    method: 'POST',
    url: '/members/:memberId/deactivate',
    action: 'member.manage',
    // Open while suspended: removing access is never blocked.
    allowedWhileSuspended: true,
    input: { params: MemberParamsSchema },
    output: MemberChangeResultSchema,
    audit: { action: 'member.deactivate', resource: memberResource },
    handler: ({ db, actor, params }) =>
      deactivateMember(db, revokeMemberSessions, actor, { memberId: params.memberId }),
  });

  const directoryRoute = tenantRoute({
    method: 'GET',
    url: '/members/directory',
    action: 'member.directory',
    input: { query: PageQuerySchema },
    output: pageOf(MemberDirectoryEntrySchema),
    handler: ({ db, query }) => listMemberDirectory(db, query),
  });

  const setBranchesRoute = tenantRoute({
    method: 'POST',
    url: '/members/:memberId/branches',
    action: 'member.manage',
    input: { params: MemberParamsSchema, body: SetMemberBranchesBodySchema },
    output: MemberChangeResultSchema,
    audit: { action: 'member.branches_change', resource: memberResource },
    handler: ({ db, params, body }) =>
      setMemberBranches(db, { memberId: params.memberId, branchIds: body.branchIds }),
  });

  const reassignRoute = tenantRoute({
    method: 'POST',
    url: '/members/:memberId/reassign',
    action: 'member.manage',
    input: { params: MemberParamsSchema, body: ReassignWorkBodySchema },
    output: ReassignWorkResultSchema,
    audit: { action: 'member.reassign_work', resource: memberResource },
    handler: ({ db, actor, requestId, params, body }) =>
      reassignMemberWork(db, actor, requestId, {
        fromMemberId: params.memberId,
        toMemberId: body.toMemberId,
      }),
  });

  return [
    listRoute,
    directoryRoute,
    inviteRoute,
    changeRoleRoute,
    deactivateRoute,
    setBranchesRoute,
    reassignRoute,
  ];
}
