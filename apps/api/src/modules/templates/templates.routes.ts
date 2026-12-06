import {
  CreateTemplateBodySchema,
  InstallDefaultTemplatesResultSchema,
  NewTemplateVersionBodySchema,
  pageOf,
  TemplateChangeResultSchema,
  TemplateListItemSchema,
  TemplateListQuerySchema,
  TemplateParamsSchema,
  TemplateSchema,
  TemplateVersionSchema,
  TemplateVersionsQuerySchema,
  UpdateTemplateBodySchema,
} from '@aos/shared';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  addTemplateVersion,
  createTemplate,
  installDefaultTemplates,
  listTemplates,
  listTemplateVersions,
  readTemplate,
  updateTemplate,
  type TemplateWork,
} from './templates.service';

export interface TemplateDependencies {
  clock: () => Date;
}

async function templateWork<TBody, TQuery, TParams>(
  context: TenantHandlerContext<TBody, TQuery, TParams>,
): Promise<TemplateWork> {
  return {
    db: context.db,
    actor: context.actor,
    memberId: await findActorMemberId(context.db, context.actor),
  };
}

const templateResource = (result: { templateId: string }) => ({
  type: 'template',
  id: result.templateId,
});

/**
 * Template routes: list, read, versions, create, new version, rename or
 * archive, and install the defaults.
 *
 * @param dependencies - The clock
 * @returns The routes, for routes.ts
 */
export function templateRoutes(dependencies: TemplateDependencies): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/templates',
      action: 'template.read',
      input: { query: TemplateListQuerySchema },
      output: pageOf(TemplateListItemSchema),
      handler: async ({ db, query }) => listTemplates(db, query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/templates/:templateId',
      action: 'template.read',
      input: { params: TemplateParamsSchema },
      output: TemplateSchema,
      handler: async ({ db, params }) => readTemplate(db, params.templateId),
    }),
    tenantRoute({
      method: 'GET',
      url: '/templates/:templateId/versions',
      action: 'template.read',
      input: { params: TemplateParamsSchema, query: TemplateVersionsQuerySchema },
      output: pageOf(TemplateVersionSchema),
      handler: async ({ db, params, query }) =>
        listTemplateVersions(db, { templateId: params.templateId, page: query }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/templates',
      action: 'template.manage',
      input: { body: CreateTemplateBodySchema },
      output: TemplateChangeResultSchema,
      audit: { action: 'template.create', resource: templateResource },
      handler: async (context) => createTemplate(await templateWork(context), context.body),
    }),
    tenantRoute({
      method: 'POST',
      url: '/templates/defaults',
      action: 'template.manage',
      output: InstallDefaultTemplatesResultSchema,
      audit: {
        action: 'template.install_defaults',
        resource: () => ({ type: 'template', id: 'defaults' }),
      },
      handler: async (context) => installDefaultTemplates(await templateWork(context)),
    }),
    tenantRoute({
      method: 'POST',
      url: '/templates/:templateId/versions',
      action: 'template.manage',
      input: { params: TemplateParamsSchema, body: NewTemplateVersionBodySchema },
      output: TemplateChangeResultSchema,
      audit: { action: 'template.version_create', resource: templateResource },
      handler: async (context) =>
        addTemplateVersion(await templateWork(context), {
          templateId: context.params.templateId,
          body: context.body.body,
        }),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/templates/:templateId',
      action: 'template.manage',
      input: { params: TemplateParamsSchema, body: UpdateTemplateBodySchema },
      output: TemplateChangeResultSchema,
      audit: { action: 'template.update', resource: templateResource },
      handler: async (context) =>
        updateTemplate(await templateWork(context), {
          templateId: context.params.templateId,
          body: context.body,
          now: dependencies.clock(),
        }),
    }),
  ];
}
