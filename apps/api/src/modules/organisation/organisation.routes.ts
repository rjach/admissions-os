import {
  BranchChangeResultSchema,
  BranchParamsSchema,
  BranchSchema,
  CreateBranchBodySchema,
  OrganisationChangeResultSchema,
  OrganisationSettingsSchema,
  PageQuerySchema,
  pageOf,
  UpdateBranchBodySchema,
  UpdateOrganisationBodySchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import {
  closeBranch,
  createBranch,
  listBranches,
  readOrganisationSettings,
  updateBranch,
  updateOrganisationSettings,
} from './organisation.service';

const branchResource = (result: { branchId: string }) => ({ type: 'branch', id: result.branchId });

/**
 * Settings routes: the organisation and its branches.
 *
 * @param dependencies - The clock, for when a branch closes
 * @returns The routes, for routes.ts
 */
export function organisationRoutes(dependencies: { clock: Clock }): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/organisation',
      action: 'organisation.read',
      output: OrganisationSettingsSchema,
      handler: ({ db, directory, actor }) => readOrganisationSettings(db, directory, actor),
    }),
    tenantRoute({
      method: 'PUT',
      url: '/organisation',
      action: 'organisation.update',
      input: { body: UpdateOrganisationBodySchema },
      output: OrganisationChangeResultSchema,
      audit: {
        action: 'organisation.update',
        resource: (result) => ({ type: 'organisation', id: result.organisationId }),
      },
      handler: ({ db, actor, body }) => updateOrganisationSettings(db, actor, body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/branches',
      action: 'branch.read',
      input: { query: PageQuerySchema },
      output: pageOf(BranchSchema),
      handler: ({ db, query }) => listBranches(db, query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/branches',
      action: 'branch.manage',
      input: { body: CreateBranchBodySchema },
      output: BranchChangeResultSchema,
      audit: { action: 'branch.create', resource: branchResource },
      handler: ({ db, actor, body }) => createBranch(db, actor, body),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/branches/:branchId',
      action: 'branch.manage',
      input: { params: BranchParamsSchema, body: UpdateBranchBodySchema },
      output: BranchChangeResultSchema,
      audit: { action: 'branch.update', resource: branchResource },
      handler: ({ db, params, body }) => updateBranch(db, params.branchId, body),
    }),
    tenantRoute({
      method: 'POST',
      url: '/branches/:branchId/close',
      action: 'branch.manage',
      input: { params: BranchParamsSchema },
      output: BranchChangeResultSchema,
      audit: { action: 'branch.close', resource: branchResource },
      handler: ({ db, params }) => closeBranch(db, params.branchId, dependencies.clock()),
    }),
  ];
}
