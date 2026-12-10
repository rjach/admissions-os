import {
  ApplicationBoardQuerySchema,
  ApplicationChangeResultSchema,
  ApplicationHistoryQuerySchema,
  ApplicationListItemSchema,
  ApplicationPackSchema,
  ApplicationParamsSchema,
  ApplicationSchema,
  ApplicationStageChangeSchema,
  ApplicationStagesQuerySchema,
  ApplicationStagesSchema,
  ChangeApplicationStageBodySchema,
  CreateApplicationBodySchema,
  pageOf,
  RecordNocBodySchema,
  StudentApplicationsQuerySchema,
  StudentParamsSchema,
  UpdateApplicationBodySchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import { findActorMemberId } from '../members';
import { readApplicationPack } from './application-pack.service';
import {
  changeApplicationStage,
  createApplication,
  listApplicationBoard,
  listApplicationHistory,
  listApplicationStages,
  listStudentApplications,
  readApplication,
  updateApplication,
  type ApplicationWork,
} from './applications.service';
import { recordNoc } from './noc.service';

export interface ApplicationDependencies {
  clock: () => Date;
  /** Stage names come from the destination pack. */
  packs: PackLibrary;
}

async function applicationWork<TBody, TQuery, TParams>(
  context: TenantHandlerContext<TBody, TQuery, TParams>,
  clock: () => Date,
): Promise<ApplicationWork> {
  return {
    db: context.db,
    actor: context.actor,
    memberId: await findActorMemberId(context.db, context.actor),
    now: clock(),
  };
}

const applicationResource = (result: { applicationId: string }) => ({
  type: 'application',
  id: result.applicationId,
});

/**
 * Application routes: the board and its columns, a student's applications,
 * one application with its history, create, change, stage moves, the NOC and the pack.
 *
 * @param dependencies - The clock and the country packs
 * @returns The routes, for routes.ts
 */
export function applicationRoutes(dependencies: ApplicationDependencies): RegisteredRoute[] {
  const { clock, packs } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/applications',
      action: 'application.read',
      input: { query: ApplicationBoardQuerySchema },
      output: pageOf(ApplicationListItemSchema),
      handler: async ({ db, actor, query }) =>
        listApplicationBoard(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/applications/stages',
      action: 'application.read',
      input: { query: ApplicationStagesQuerySchema },
      output: ApplicationStagesSchema,
      handler: async ({ db, actor, query }) =>
        listApplicationStages(db, actor, await findActorMemberId(db, actor), {
          packs,
          destinationCountry: query.destinationCountry,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/applications',
      action: 'application.read',
      input: { params: StudentParamsSchema, query: StudentApplicationsQuerySchema },
      output: pageOf(ApplicationListItemSchema),
      handler: async ({ db, actor, params, query }) =>
        listStudentApplications(db, actor, await findActorMemberId(db, actor), {
          studentId: params.studentId,
          page: query,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/applications/:applicationId',
      action: 'application.read',
      input: { params: ApplicationParamsSchema },
      output: ApplicationSchema,
      handler: async ({ db, actor, params }) =>
        readApplication(db, actor, await findActorMemberId(db, actor), {
          applicationId: params.applicationId,
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/applications/:applicationId/history',
      action: 'application.read',
      input: { params: ApplicationParamsSchema, query: ApplicationHistoryQuerySchema },
      output: pageOf(ApplicationStageChangeSchema),
      handler: async ({ db, actor, params, query }) =>
        listApplicationHistory(db, actor, await findActorMemberId(db, actor), {
          applicationId: params.applicationId,
          page: query,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/applications/:applicationId/pack',
      action: 'application.pack_read',
      input: { params: ApplicationParamsSchema },
      output: ApplicationPackSchema,
      handler: async ({ db, actor, params }) =>
        readApplicationPack(db, actor, await findActorMemberId(db, actor), {
          applicationId: params.applicationId,
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/applications',
      action: 'application.create',
      input: { params: StudentParamsSchema, body: CreateApplicationBodySchema },
      output: ApplicationChangeResultSchema,
      audit: { action: 'application.create', resource: applicationResource },
      handler: async (context) =>
        createApplication(await applicationWork(context, clock), {
          studentId: context.params.studentId,
          body: context.body,
        }),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/applications/:applicationId',
      action: 'application.update',
      input: { params: ApplicationParamsSchema, body: UpdateApplicationBodySchema },
      output: ApplicationChangeResultSchema,
      audit: { action: 'application.update', resource: applicationResource },
      handler: async (context) =>
        updateApplication(await applicationWork(context, clock), {
          applicationId: context.params.applicationId,
          body: context.body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/applications/:applicationId/stage',
      action: 'application.stage_change',
      input: { params: ApplicationParamsSchema, body: ChangeApplicationStageBodySchema },
      output: ApplicationChangeResultSchema,
      audit: { action: 'application.stage_change', resource: applicationResource },
      handler: async (context) =>
        changeApplicationStage(await applicationWork(context, clock), {
          applicationId: context.params.applicationId,
          stage: context.body.stage,
        }),
    }),
    tenantRoute({
      method: 'PUT',
      url: '/applications/:applicationId/noc',
      action: 'noc.manage',
      input: { params: ApplicationParamsSchema, body: RecordNocBodySchema },
      output: ApplicationChangeResultSchema,
      audit: { action: 'application.noc_record', resource: applicationResource },
      handler: async (context) =>
        recordNoc(await applicationWork(context, clock), {
          applicationId: context.params.applicationId,
          body: context.body,
        }),
    }),
  ];
}
