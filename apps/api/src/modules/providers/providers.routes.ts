import {
  CreateProviderBodySchema,
  pageOf,
  ProviderChangeResultSchema,
  ProviderListItemSchema,
  ProviderListQuerySchema,
  ProviderParamsSchema,
  ProviderSchema,
  RecordRegistrationCheckBodySchema,
  RegistrationCheckListQuerySchema,
  RegistrationCheckResultSchema,
  RegistrationCheckSchema,
  UpdateProviderBodySchema,
} from '@aos/shared';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  createProvider,
  listProviders,
  listRegistrationChecks,
  readProvider,
  recordRegistrationCheck,
  updateProvider,
  type ProviderWork,
} from './providers.service';

export interface ProviderDependencies {
  clock: () => Date;
}

async function providerWork<TBody, TQuery, TParams>(
  context: TenantHandlerContext<TBody, TQuery, TParams>,
  clock: () => Date,
): Promise<ProviderWork> {
  return {
    db: context.db,
    actor: context.actor,
    memberId: await findActorMemberId(context.db, context.actor),
    now: clock(),
  };
}

const providerResource = (result: { providerId: string }) => ({
  type: 'provider',
  id: result.providerId,
});

/**
 * Provider routes: list, read, create, change or archive, and the
 * registration checks that open the provider gate.
 *
 * @param dependencies - The clock, for today's gates
 * @returns The routes, for routes.ts
 */
export function providerRoutes(dependencies: ProviderDependencies): RegisteredRoute[] {
  const { clock } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/providers',
      action: 'provider.read',
      input: { query: ProviderListQuerySchema },
      output: pageOf(ProviderListItemSchema),
      handler: async ({ db, query }) => listProviders(db, query, clock()),
    }),
    tenantRoute({
      method: 'GET',
      url: '/providers/:providerId',
      action: 'provider.read',
      input: { params: ProviderParamsSchema },
      output: ProviderSchema,
      handler: async ({ db, params }) => readProvider(db, params.providerId, clock()),
    }),
    tenantRoute({
      method: 'GET',
      url: '/providers/:providerId/registration-checks',
      action: 'provider.read',
      input: { params: ProviderParamsSchema, query: RegistrationCheckListQuerySchema },
      output: pageOf(RegistrationCheckSchema),
      handler: async ({ db, params, query }) =>
        listRegistrationChecks(db, { providerId: params.providerId, page: query }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/providers',
      action: 'provider.manage',
      input: { body: CreateProviderBodySchema },
      output: ProviderChangeResultSchema,
      audit: { action: 'provider.create', resource: providerResource },
      handler: async (context) => createProvider(await providerWork(context, clock), context.body),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/providers/:providerId',
      action: 'provider.manage',
      input: { params: ProviderParamsSchema, body: UpdateProviderBodySchema },
      output: ProviderChangeResultSchema,
      audit: { action: 'provider.update', resource: providerResource },
      handler: async (context) =>
        updateProvider(await providerWork(context, clock), {
          providerId: context.params.providerId,
          body: context.body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/providers/:providerId/registration-checks',
      action: 'provider.manage',
      input: { params: ProviderParamsSchema, body: RecordRegistrationCheckBodySchema },
      output: RegistrationCheckResultSchema,
      audit: { action: 'provider.registration_check', resource: providerResource },
      handler: async (context) =>
        recordRegistrationCheck(await providerWork(context, clock), {
          providerId: context.params.providerId,
          body: context.body,
        }),
    }),
  ];
}
