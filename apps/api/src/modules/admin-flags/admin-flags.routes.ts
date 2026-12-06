import {
  FlagListQuerySchema,
  FlagPageSchema,
  KnownFlagListSchema,
  KnownFlagsQuerySchema,
  SetFlagBodySchema,
  SetFlagResultSchema,
} from '@aos/shared';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import { listFlags, listKnownFlags, setFlag, type FlagChange } from './admin-flags.service';

// A tenant flag is recorded against the organisation, so it shows in that tenant's admin history.
const flagTarget = (result: FlagChange) =>
  result.organisationId
    ? { type: 'organisation', id: result.organisationId }
    : { type: 'feature_flag', id: result.flagId };

/**
 * Feature flags and kill switches: list and set.
 *
 * @returns The routes, for routes.ts
 */
export function adminFlagRoutes(): RegisteredRoute[] {
  const listRoute = adminRoute({
    method: 'GET',
    url: '/admin/flags',
    action: 'flag.read',
    input: { query: FlagListQuerySchema },
    output: FlagPageSchema,
    handler: ({ db, query }) => listFlags(db, query),
  });

  // Every known feature's switch, so the portal shows one even before it was ever set.
  const knownRoute = adminRoute({
    method: 'GET',
    url: '/admin/flags/known',
    action: 'flag.read',
    input: { query: KnownFlagsQuerySchema },
    output: KnownFlagListSchema,
    handler: ({ db, query }) => listKnownFlags(db, query),
  });

  const setRoute = adminRoute({
    method: 'POST',
    url: '/admin/flags',
    action: 'flag.manage',
    input: { body: SetFlagBodySchema },
    output: SetFlagResultSchema,
    audit: { action: 'flag.set', target: flagTarget },
    handler: ({ db, body, actor }) => setFlag(db, body, actor.staffId),
  });

  return [listRoute, knownRoute, setRoute];
}
