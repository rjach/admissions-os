import { authRoutes } from './modules/auth';
import { memberRoutes } from './modules/members';
import { createStaffAuth, type StaffAuthDependencies } from './platform/auth/staff-auth';
import { healthRoute, readyRoute } from './platform/http/health';
import type { RegisteredRoute } from './platform/http/route';

export interface RouteListDependencies extends StaffAuthDependencies {
  /** Invite links point at the web app. */
  webOrigin: string;
}

/**
 * Every route the API serves. A module adds its routes here by exporting a
 * list from its index.ts. Nothing is served that is not in this list.
 *
 * The full database is used here only to build platform/auth's sign-in
 * operations and the readiness check. Modules get those operations, never the client.
 *
 * @param dependencies - What the modules need beyond the request pipeline
 */
export function createRoutes(dependencies: RouteListDependencies): readonly RegisteredRoute[] {
  const auth = createStaffAuth(dependencies);
  return [
    healthRoute,
    readyRoute(() => dependencies.db.ping()),
    ...authRoutes({ auth }),
    ...memberRoutes({
      clock: dependencies.clock,
      webOrigin: dependencies.webOrigin,
      revokeMemberSessions: auth.revokeMemberSessions,
    }),
  ];
}
