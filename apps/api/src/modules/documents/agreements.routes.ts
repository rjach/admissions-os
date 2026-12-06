import {
  AgreementChangeResultSchema,
  AgreementListItemSchema,
  AgreementListQuerySchema,
  AgreementParamsSchema,
  AgreementSchema,
  GenerateAgreementBodySchema,
  pageOf,
  RecordAgreementSentBodySchema,
  StudentParamsSchema,
  UploadTicketSchema,
} from '@aos/shared';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import type { DocumentStorage } from '../../platform/storage/storage';
import {
  generateAgreement,
  listAgreements,
  readAgreement,
  recordAgreementSent,
} from './agreements.service';
import { staffFileWork } from './documents.routes';
import { loadVisibleFile } from './file-work';
import { issueAgreementUploadTicket } from './uploads.service';

export interface AgreementDependencies {
  storage: DocumentStorage;
  clock: () => Date;
}

const agreementResource = (result: { agreementId: string }) => ({
  type: 'agreement',
  id: result.agreementId,
});

/**
 * Service agreement routes: list, read, generate, record handover, and the
 * ticket to upload the signed copy (completed through the document routes).
 *
 * @param dependencies - Storage and clock
 * @returns The routes, for routes.ts
 */
export function agreementRoutes(dependencies: AgreementDependencies): RegisteredRoute[] {
  const { clock, storage } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/agreements',
      action: 'agreement.read',
      input: { params: StudentParamsSchema, query: AgreementListQuerySchema },
      output: pageOf(AgreementListItemSchema),
      handler: async (context) =>
        listAgreements(await staffFileWork(context, clock), {
          studentId: context.params.studentId,
          page: context.query,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/agreements/:agreementId',
      action: 'agreement.read',
      input: { params: AgreementParamsSchema },
      output: AgreementSchema,
      handler: async (context) =>
        readAgreement(await staffFileWork(context, clock), context.params),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/agreements',
      action: 'agreement.manage',
      input: { params: StudentParamsSchema, body: GenerateAgreementBodySchema },
      output: AgreementChangeResultSchema,
      audit: { action: 'agreement.generate', resource: agreementResource },
      handler: async (context) =>
        generateAgreement(await staffFileWork(context, clock), context.directory, {
          studentId: context.params.studentId,
          body: context.body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/agreements/:agreementId/sent',
      action: 'agreement.manage',
      input: { params: AgreementParamsSchema, body: RecordAgreementSentBodySchema },
      output: AgreementChangeResultSchema,
      audit: { action: 'agreement.send_record', resource: agreementResource },
      handler: async (context) =>
        recordAgreementSent(await staffFileWork(context, clock), {
          ...context.params,
          channel: context.body.channel,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/agreements/:agreementId/upload-ticket',
      action: 'agreement.manage',
      input: { params: AgreementParamsSchema },
      output: UploadTicketSchema,
      audit: {
        action: 'document.upload_start',
        resource: (result) => ({ type: 'document', id: result.documentId }),
      },
      handler: async (context) => {
        const work = await staffFileWork(context, clock);
        const student = await loadVisibleFile(work, context.params.studentId);
        return issueAgreementUploadTicket(work, storage, {
          studentId: student.id,
          agreementId: context.params.agreementId,
          uploader: { kind: 'member', memberId: work.memberId },
        });
      },
    }),
  ];
}
