import { authRoutes, type AuthDependencies } from './modules/auth';
import { memberRoutes, type MemberDependencies } from './modules/members';
import { healthRoute, readyRoute } from './platform/http/health';
import type { RegisteredRoute } from './platform/http/route';

export type RouteListDependencies = AuthDependencies & MemberDependencies;

/**
 * Every route the API serves. A module adds its routes here by exporting a
 * list from its index.ts. Nothing is served that is not in this list.
 *
 * @param dependencies - What the modules need beyond the request pipeline
 */
export function createRoutes(dependencies: RouteListDependencies): readonly RegisteredRoute[] {
  return [healthRoute, readyRoute, ...authRoutes(dependencies), ...memberRoutes(dependencies)];
}
