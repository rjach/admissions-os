import {
  ApplicationParamsSchema,
  ChangeVisaStageBodySchema,
  FundsWorksheetChangeResultSchema,
  FundsWorksheetSchema,
  pageOf,
  RevealedHealthExaminationSchema,
  RevealedRefusalSchema,
  SaveFundsWorksheetBodySchema,
  UpdateVisaCaseBodySchema,
  VisaBoardQuerySchema,
  VisaCaseListItemSchema,
  VisaCaseParamsSchema,
  VisaCaseSchema,
  VisaChangeResultSchema,
  VisaHistoryQuerySchema,
  VisaStageChangeSchema,
  VisaStagesQuerySchema,
  VisaStagesSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { FieldKey } from '../../platform/field-encryption';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import { findActorMemberId } from '../members';
import { readFundsWorksheet, saveFundsWorksheet } from './funds-worksheet.service';
import { listVisaBoard, listVisaHistory, listVisaStages } from './visa-board.service';
import {
  changeVisaStage,
  openVisaCase,
  readVisaCase,
  revealHealthExamination,
  revealRefusal,
  updateVisaCase,
} from './visa.service';
import type { VisaWork } from './visa-work';

export interface VisaDependencies {
  clock: () => Date;
  /** Stage names and living-cost figures come from the destination pack. */
  packs: PackLibrary;
  /** Seals and opens the health examination, the refusal and the worksheet amounts. */
  fieldKey: FieldKey;
}

const visaCaseResource = (result: { visaCaseId: string }) => ({
  type: 'visa_case',
  id: result.visaCaseId,
});

/**
 * Visa case routes: the board and its columns, one case with its history,
 * opening a case from an application, records, stage moves, the audited
 * reveals and the funds worksheet.
 *
 * @param dependencies - The clock, the country packs and the field key
 * @returns The routes, for routes.ts
 */
export function visaRoutes(dependencies: VisaDependencies): RegisteredRoute[] {
  const { clock, packs, fieldKey } = dependencies;

  async function visaWork<TBody, TQuery, TParams>(
    context: TenantHandlerContext<TBody, TQuery, TParams>,
  ): Promise<VisaWork> {
    return {
      db: context.db,
      actor: context.actor,
      memberId: await findActorMemberId(context.db, context.actor),
      now: clock(),
      packs,
      fieldKey,
    };
  }

  return [
    tenantRoute({
      method: 'GET',
      url: '/visa-cases',
      action: 'visa.read',
      input: { query: VisaBoardQuerySchema },
      output: pageOf(VisaCaseListItemSchema),
      handler: async ({ db, actor, query }) =>
        listVisaBoard(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/visa-cases/stages',
      action: 'visa.read',
      input: { query: VisaStagesQuerySchema },
      output: VisaStagesSchema,
      handler: async ({ db, actor, query }) =>
        listVisaStages(db, actor, await findActorMemberId(db, actor), {
          packs,
          destinationCountry: query.destinationCountry,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/visa-cases/:visaCaseId',
      action: 'visa.read',
      input: { params: VisaCaseParamsSchema },
      output: VisaCaseSchema,
      handler: async ({ db, actor, params }) =>
        readVisaCase(db, actor, await findActorMemberId(db, actor), {
          visaCaseId: params.visaCaseId,
          packs,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/visa-cases/:visaCaseId/history',
      action: 'visa.read',
      input: { params: VisaCaseParamsSchema, query: VisaHistoryQuerySchema },
      output: pageOf(VisaStageChangeSchema),
      handler: async ({ db, actor, params, query }) =>
        listVisaHistory(db, actor, await findActorMemberId(db, actor), {
          visaCaseId: params.visaCaseId,
          page: query,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/applications/:applicationId/visa-case',
      action: 'visa.update',
      input: { params: ApplicationParamsSchema },
      output: VisaChangeResultSchema,
      audit: { action: 'visa_case.open', resource: visaCaseResource },
      handler: async (context) =>
        openVisaCase(await visaWork(context), { applicationId: context.params.applicationId }),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/visa-cases/:visaCaseId',
      action: 'visa.update',
      input: { params: VisaCaseParamsSchema, body: UpdateVisaCaseBodySchema },
      output: VisaChangeResultSchema,
      audit: { action: 'visa_case.update', resource: visaCaseResource },
      handler: async (context) =>
        updateVisaCase(await visaWork(context), {
          visaCaseId: context.params.visaCaseId,
          body: context.body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/visa-cases/:visaCaseId/stage',
      action: 'visa.stage_change',
      input: { params: VisaCaseParamsSchema, body: ChangeVisaStageBodySchema },
      output: VisaChangeResultSchema,
      audit: { action: 'visa_case.stage_change', resource: visaCaseResource },
      handler: async (context) =>
        changeVisaStage(await visaWork(context), {
          visaCaseId: context.params.visaCaseId,
          body: context.body,
        }),
    }),
    // Reveals are POST, so the read runs in a transaction with its audit event
    // (personal-data.md: reads of sensitive data are audited).
    tenantRoute({
      method: 'POST',
      url: '/visa-cases/:visaCaseId/reveal/health-examination',
      action: 'visa.reveal_sensitive',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: VisaCaseParamsSchema },
      output: RevealedHealthExaminationSchema,
      audit: { action: 'visa_case.reveal_health_examination', resource: visaCaseResource },
      handler: async ({ db, actor, params }) =>
        revealHealthExamination(
          db,
          actor,
          await findActorMemberId(db, actor),
          fieldKey,
          params.visaCaseId,
        ),
    }),
    tenantRoute({
      method: 'POST',
      url: '/visa-cases/:visaCaseId/reveal/refusal',
      action: 'visa.reveal_sensitive',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: VisaCaseParamsSchema },
      output: RevealedRefusalSchema,
      audit: { action: 'visa_case.reveal_refusal', resource: visaCaseResource },
      handler: async ({ db, actor, params }) =>
        revealRefusal(db, actor, await findActorMemberId(db, actor), fieldKey, params.visaCaseId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/visa-cases/:visaCaseId/funds-worksheet/read',
      action: 'funds_worksheet.read',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: VisaCaseParamsSchema },
      output: FundsWorksheetSchema,
      audit: { action: 'funds_worksheet.read', resource: visaCaseResource },
      handler: async ({ db, actor, params }) =>
        readFundsWorksheet(db, actor, await findActorMemberId(db, actor), {
          visaCaseId: params.visaCaseId,
          packs,
          fieldKey,
        }),
    }),
    tenantRoute({
      method: 'PUT',
      url: '/visa-cases/:visaCaseId/funds-worksheet',
      action: 'funds_worksheet.write',
      input: { params: VisaCaseParamsSchema, body: SaveFundsWorksheetBodySchema },
      output: FundsWorksheetChangeResultSchema,
      audit: { action: 'funds_worksheet.save', resource: visaCaseResource },
      handler: async (context) =>
        saveFundsWorksheet(await visaWork(context), {
          visaCaseId: context.params.visaCaseId,
          body: context.body,
        }),
    }),
  ];
}
