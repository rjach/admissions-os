import {
  SupportDecisionResultSchema,
  SupportRequestListQuerySchema,
  SupportRequestPageSchema,
  SupportRequestParamsSchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import type { SupportSessions } from '../../platform/auth/support-session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  approveSupportRequest,
  denySupportRequest,
  endSupportRequest,
  listSupportRequests,
} from './support-access.service';

export interface SupportAccessDependencies {
  clock: Clock;
  /** Ends every support session of a request. Routes never reach sessions themselves. */
  revokeSupportSessions: SupportSessions['revokeForRequest'];
}

const BASE = '/support-access-requests';
const requestResource = (result: { requestId: string }) => ({
  type: 'support_access_request',
  id: result.requestId,
});

/**
 * Support access for the organisation's owner: list Admissions OS support's
 * requests, approve, deny, end early. Each decision is open while suspended:
 * an owner must always be able to control who reads their records.
 *
 * @param dependencies - Clock and the session revocation from platform/auth
 * @returns The routes, for routes.ts
 */
export function supportAccessRoutes(dependencies: SupportAccessDependencies): RegisteredRoute[] {
  const { clock, revokeSupportSessions } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: BASE,
      action: 'support_access.read',
      input: { query: SupportRequestListQuerySchema },
      output: SupportRequestPageSchema,
      handler: ({ db, query }) => listSupportRequests(db, query, clock()),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/:requestId/approve`,
      action: 'support_access.decide',
      allowedWhileSuspended: true,
      input: { params: SupportRequestParamsSchema },
      output: SupportDecisionResultSchema,
      audit: { action: 'support.approve', resource: requestResource },
      handler: async ({ db, actor, params }) =>
        approveSupportRequest(db, {
          requestId: params.requestId,
          memberId: await findActorMemberId(db, actor),
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/:requestId/deny`,
      action: 'support_access.decide',
      allowedWhileSuspended: true,
      input: { params: SupportRequestParamsSchema },
      output: SupportDecisionResultSchema,
      audit: { action: 'support.deny', resource: requestResource },
      handler: async ({ db, actor, params }) =>
        denySupportRequest(db, {
          requestId: params.requestId,
          memberId: await findActorMemberId(db, actor),
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/:requestId/end`,
      action: 'support_access.decide',
      allowedWhileSuspended: true,
      input: { params: SupportRequestParamsSchema },
      output: SupportDecisionResultSchema,
      audit: { action: 'support.end', resource: requestResource },
      handler: ({ db, params }) =>
        endSupportRequest(db, revokeSupportSessions, {
          requestId: params.requestId,
          now: clock(),
        }),
    }),
  ];
}
