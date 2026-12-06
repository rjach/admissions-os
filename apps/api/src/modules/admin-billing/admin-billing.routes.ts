import {
  ChangePlanBodySchema,
  ExtendPilotBodySchema,
  OrganisationParamsSchema,
  PlanChangeResultSchema,
  PlanListSchema,
  SetCustomPriceBodySchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import {
  changePlan,
  extendPilot,
  listPlans,
  setCustomPrice,
  type PlanChangeOutcome,
} from './admin-billing.service';

export interface AdminBillingDependencies {
  clock: Clock;
}

const organisationTarget = (result: PlanChangeOutcome) => ({
  type: 'organisation',
  id: result.organisationId,
});

// The tenant sees each plan change in its own audit log, as Admissions OS support.
const planChangeCopy = (result: PlanChangeOutcome) => ({
  orgId: result.organisationId,
  resourceType: 'plan_change',
  resourceId: result.planChangeId,
});

/**
 * The plan and price page: plans, change plan, custom price, extend pilot.
 *
 * @param dependencies - The clock
 * @returns The routes, for routes.ts
 */
export function adminBillingRoutes({ clock }: AdminBillingDependencies): RegisteredRoute[] {
  const listPlansRoute = adminRoute({
    method: 'GET',
    url: '/admin/plans',
    action: 'plan.read',
    output: PlanListSchema,
    handler: ({ db }) => listPlans(db),
  });

  const changePlanRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants/:organisationId/plan',
    action: 'plan.change',
    input: { params: OrganisationParamsSchema, body: ChangePlanBodySchema },
    output: PlanChangeResultSchema,
    audit: { action: 'plan.change', target: organisationTarget, tenantCopy: planChangeCopy },
    handler: ({ db, actor, params, body }) =>
      changePlan(db, body, {
        organisationId: params.organisationId,
        staffId: actor.staffId,
        now: clock(),
      }),
  });

  const customPriceRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants/:organisationId/custom-price',
    action: 'plan.custom_price',
    input: { params: OrganisationParamsSchema, body: SetCustomPriceBodySchema },
    output: PlanChangeResultSchema,
    audit: { action: 'plan.custom_price', target: organisationTarget, tenantCopy: planChangeCopy },
    handler: ({ db, actor, params, body }) =>
      setCustomPrice(db, body, {
        organisationId: params.organisationId,
        staffId: actor.staffId,
        now: clock(),
      }),
  });

  const extendPilotRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants/:organisationId/extend-pilot',
    action: 'plan.extend_pilot',
    input: { params: OrganisationParamsSchema, body: ExtendPilotBodySchema },
    output: PlanChangeResultSchema,
    audit: { action: 'plan.extend_pilot', target: organisationTarget, tenantCopy: planChangeCopy },
    handler: ({ db, actor, params, body }) =>
      extendPilot(db, body, {
        organisationId: params.organisationId,
        staffId: actor.staffId,
        now: clock(),
      }),
  });

  return [listPlansRoute, changePlanRoute, customPriceRoute, extendPilotRoute];
}
