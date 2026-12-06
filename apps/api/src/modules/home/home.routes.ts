import { DashboardSchema, TodaySchema } from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import { readDashboard, readToday } from './home.service';

/**
 * `/today` and `/dashboard` data.
 *
 * @param dependencies - The clock, for "the next seven days"
 * @returns The routes, for routes.ts
 */
export function homeRoutes(dependencies: { clock: Clock }): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/today',
      action: 'today.read',
      output: TodaySchema,
      handler: async ({ db, actor }) =>
        readToday(db, actor, await findActorMemberId(db, actor), dependencies.clock()),
    }),
    tenantRoute({
      method: 'GET',
      url: '/dashboard',
      action: 'dashboard.read',
      output: DashboardSchema,
      handler: ({ db, actor }) => readDashboard(db, actor),
    }),
  ];
}
