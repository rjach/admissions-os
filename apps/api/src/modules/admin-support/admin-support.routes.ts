import {
  AdminSupportRequestListQuerySchema,
  AdminSupportRequestPageSchema,
  AdminSupportRequestParamsSchema,
  OrganisationParamsSchema,
  RequestSupportAccessBodySchema,
  SupportActionBodySchema,
  SupportHandoffCodeSchema,
  SupportRequestChangeResultSchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import type { SupportSessions } from '../../platform/auth/support-session';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import {
  endSupportAccess,
  listSupportRequests,
  openSupportSession,
  requestSupportAccess,
  type SupportRequestChange,
} from './admin-support.service';

export interface AdminSupportDependencies {
  clock: Clock;
  /** The staff app's origin from configuration (WEB_ORIGIN): where support types the code. */
  webOrigin: string;
  /** Issue the one-time code and end sessions. The admin client never reaches sessions. */
  supportSessions: Pick<SupportSessions, 'issueHandoff' | 'revokeForRequest'>;
}

const BASE = '/admin/tenants/:organisationId/support-requests';

// Against the organisation, like every admin event about one tenant, so it shows in that
// tenant's admin history.
const organisationTarget = (result: SupportRequestChange) => ({
  type: 'organisation',
  id: result.organisationId,
});

// The organisation sees each step in its own audit log, as Admissions OS support.
const requestCopy = (result: SupportRequestChange) => ({
  orgId: result.organisationId,
  resourceType: 'support_access_request',
  resourceId: result.requestId,
});

/**
 * Support sessions in the admin portal: ask for access, see the answer, open
 * the session with a one-time code, end it early.
 *
 * @param dependencies - Clock and the support session operations from platform/auth
 * @returns The routes, for routes.ts
 */
export function adminSupportRoutes(dependencies: AdminSupportDependencies): RegisteredRoute[] {
  const { clock, supportSessions, webOrigin } = dependencies;

  const listRoute = adminRoute({
    method: 'GET',
    url: BASE,
    action: 'support_access.read',
    input: { params: OrganisationParamsSchema, query: AdminSupportRequestListQuerySchema },
    output: AdminSupportRequestPageSchema,
    handler: ({ db, params, query }) =>
      listSupportRequests(db, params.organisationId, query, clock()),
  });

  const requestRoute = adminRoute({
    method: 'POST',
    url: BASE,
    action: 'support_access.manage',
    input: { params: OrganisationParamsSchema, body: RequestSupportAccessBodySchema },
    output: SupportRequestChangeResultSchema,
    audit: { action: 'support.request', target: organisationTarget, tenantCopy: requestCopy },
    handler: ({ db, params, body, actor }) =>
      requestSupportAccess(db, params.organisationId, body, {
        staffId: actor.staffId,
        now: clock(),
      }),
  });

  const openRoute = adminRoute({
    method: 'POST',
    url: `${BASE}/:requestId/open`,
    action: 'support_access.manage',
    input: { params: AdminSupportRequestParamsSchema, body: SupportActionBodySchema },
    output: SupportHandoffCodeSchema,
    audit: { action: 'support.issue_code', target: organisationTarget, tenantCopy: requestCopy },
    handler: ({ db, params, actor }) =>
      openSupportSession(db, supportSessions.issueHandoff, {
        organisationId: params.organisationId,
        requestId: params.requestId,
        staffId: actor.staffId,
        now: clock(),
        webOrigin,
      }),
  });

  const endRoute = adminRoute({
    method: 'POST',
    url: `${BASE}/:requestId/end`,
    action: 'support_access.manage',
    input: { params: AdminSupportRequestParamsSchema, body: SupportActionBodySchema },
    output: SupportRequestChangeResultSchema,
    audit: { action: 'support.end', target: organisationTarget, tenantCopy: requestCopy },
    handler: ({ db, params }) =>
      endSupportAccess(db, supportSessions.revokeForRequest, {
        organisationId: params.organisationId,
        requestId: params.requestId,
        now: clock(),
      }),
  });

  return [listRoute, requestRoute, openRoute, endRoute];
}
