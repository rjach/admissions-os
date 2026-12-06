import {
  CreateTenantBodySchema,
  CreateTenantResultSchema,
  OrganisationParamsSchema,
  TenantDetailSchema,
  TenantListQuerySchema,
  TenantPageSchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import type { Database } from '../../platform/db/database';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import { createTenant, describeTenant, listTenants } from './admin-tenants.service';

export interface AdminTenantDependencies {
  clock: Clock;
  /** Create tenant writes the first branch and owner invite through the tenant client and directory. */
  db: Pick<Database, 'tenant' | 'directory'>;
  /** The owner's invite link points at the customer web app. */
  webOrigin: string;
}

/**
 * The tenants list, tenant detail and create tenant.
 *
 * @param dependencies - Clock, tenant client and directory (for the tenant side of create) and web origin
 * @returns The routes, for routes.ts
 */
export function adminTenantRoutes(dependencies: AdminTenantDependencies): RegisteredRoute[] {
  const { clock, db: database, webOrigin } = dependencies;

  const listRoute = adminRoute({
    method: 'GET',
    url: '/admin/tenants',
    action: 'tenant.read',
    input: { query: TenantListQuerySchema },
    output: TenantPageSchema,
    handler: ({ db, query }) => listTenants(db, query, clock()),
  });

  const detailRoute = adminRoute({
    method: 'GET',
    url: '/admin/tenants/:organisationId',
    action: 'tenant.read',
    input: { params: OrganisationParamsSchema },
    output: TenantDetailSchema,
    handler: ({ db, params }) => describeTenant(db, params.organisationId),
  });

  const createRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants',
    action: 'tenant.create',
    input: { body: CreateTenantBodySchema },
    output: CreateTenantResultSchema,
    audit: {
      action: 'tenant.create',
      target: (result) => ({ type: 'organisation', id: result.organisationId }),
      tenantCopy: (result) => ({
        orgId: result.organisationId,
        resourceType: 'organisation',
        resourceId: result.organisationId,
      }),
    },
    handler: ({ db, body, actor, requestId }) =>
      createTenant(db, body, {
        database,
        webOrigin,
        staffId: actor.staffId,
        requestId,
        now: clock(),
      }),
  });

  return [listRoute, detailRoute, createRoute];
}
