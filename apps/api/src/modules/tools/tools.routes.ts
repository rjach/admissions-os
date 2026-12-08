import { ToolReferenceSchema } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { readToolReference } from './tools.service';

/**
 * `/tools` data. Reads country packs only: no tenant record is touched.
 *
 * @param dependencies - The country packs, and the clock for review dates
 * @returns The routes, for routes.ts
 */
export function toolRoutes(dependencies: { packs: PackLibrary; clock: Clock }): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/tools/reference',
      action: 'tool.read',
      output: ToolReferenceSchema,
      handler: () =>
        Promise.resolve(
          readToolReference(dependencies.packs, dependencies.clock().toISOString().slice(0, 10)),
        ),
    }),
  ];
}
