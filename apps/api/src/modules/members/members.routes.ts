import {
  ChangeMemberRoleBodySchema,
  InviteMemberBodySchema,
  InviteMemberResultSchema,
  MemberChangeResultSchema,
  MemberParamsSchema,
  MemberSchema,
  PageQuerySchema,
  pageOf,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import {
  changeMemberRole,
  deactivateMember,
  invitationFrom,
  inviteMember,
  listMembers,
} from './members.service';

export interface MemberDependencies {
  clock: Clock;
  /** Invite links point at the web app. */
  webOrigin: string;
}

const memberResource = (result: { memberId: string }) => ({
  type: 'member',
  id: result.memberId,
});

/**
 * The team routes: list, invite, change role, deactivate.
 *
 * @param dependencies - Clock and web app origin
 * @returns The routes, for routes.ts
 */
export function memberRoutes(dependencies: MemberDependencies): RegisteredRoute[] {
  const { clock, webOrigin } = dependencies;

  const listRoute = tenantRoute({
    method: 'GET',
    url: '/members',
    action: 'member.read',
    input: { query: PageQuerySchema },
    output: pageOf(MemberSchema),
    handler: ({ db, globalDb, query }) => listMembers(db, globalDb, query),
  });

  const inviteRoute = tenantRoute({
    method: 'POST',
    url: '/members/invite',
    action: 'member.manage',
    input: { body: InviteMemberBodySchema },
    output: InviteMemberResultSchema,
    audit: { action: 'member.invite', resource: memberResource },
    handler: ({ db, globalDb, actor, body }) =>
      inviteMember(
        db,
        globalDb,
        { orgId: actor.orgId, userId: actor.userId },
        invitationFrom(body),
        { now: clock(), webOrigin },
      ),
  });

  const changeRoleRoute = tenantRoute({
    method: 'POST',
    url: '/members/:memberId/role',
    action: 'member.manage',
    input: { params: MemberParamsSchema, body: ChangeMemberRoleBodySchema },
    output: MemberChangeResultSchema,
    audit: { action: 'member.role_change', resource: memberResource },
    handler: ({ db, globalDb, actor, params, body }) =>
      changeMemberRole(db, globalDb, actor, {
        memberId: params.memberId,
        role: body.role,
        now: clock(),
      }),
  });

  const deactivateRoute = tenantRoute({
    method: 'POST',
    url: '/members/:memberId/deactivate',
    action: 'member.manage',
    input: { params: MemberParamsSchema },
    output: MemberChangeResultSchema,
    audit: { action: 'member.deactivate', resource: memberResource },
    handler: ({ db, globalDb, actor, params }) =>
      deactivateMember(db, globalDb, actor, { memberId: params.memberId, now: clock() }),
  });

  return [listRoute, inviteRoute, changeRoleRoute, deactivateRoute];
}
