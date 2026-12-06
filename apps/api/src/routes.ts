import { adminAuditRoutes } from './modules/admin-audit';
import { adminAuthRoutes } from './modules/admin-auth';
import { adminBillingRoutes } from './modules/admin-billing';
import { adminFlagRoutes } from './modules/admin-flags';
import { adminStaffRoutes } from './modules/admin-staff';
import { adminTenantRoutes } from './modules/admin-tenants';
import { auditRoutes } from './modules/audit';
import { authRoutes, type AuthDependencies } from './modules/auth';
import { memberRoutes, type MemberDependencies } from './modules/members';
import type { AdminAccounts } from './platform/admin-auth/admin-accounts';
import { healthRoute, readyRoute } from './platform/http/health';
import type { RegisteredRoute } from './platform/http/route';

export type RouteListDependencies = AuthDependencies &
  MemberDependencies & {
    /** Present only when the admin portal is configured (ADMIN_ORIGIN is set). */
    adminAccounts?: AdminAccounts;
  };

function adminPortalRoutes(
  dependencies: RouteListDependencies,
  adminAccounts: AdminAccounts,
): RegisteredRoute[] {
  return [
    ...adminAuthRoutes({ adminAccounts }),
    ...adminStaffRoutes({ adminAccounts }),
    ...adminTenantRoutes({
      clock: dependencies.clock,
      db: dependencies.db,
      webOrigin: dependencies.webOrigin,
    }),
    ...adminBillingRoutes({ clock: dependencies.clock }),
    ...adminFlagRoutes(),
    ...adminAuditRoutes(),
  ];
}

/**
 * Every route the API serves. A module adds its routes here by exporting a
 * list from its index.ts. Nothing is served that is not in this list.
 *
 * @param dependencies - What the modules need beyond the request pipeline
 */
export function createRoutes(dependencies: RouteListDependencies): readonly RegisteredRoute[] {
  const { adminAccounts } = dependencies;
  return [
    healthRoute,
    readyRoute,
    ...authRoutes(dependencies),
    ...memberRoutes(dependencies),
    ...auditRoutes(),
    ...(adminAccounts ? adminPortalRoutes(dependencies, adminAccounts) : []),
  ];
}
