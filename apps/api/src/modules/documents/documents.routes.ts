import {
  AddChecklistItemBodySchema,
  can,
  ChecklistChangeResultSchema,
  ChecklistItemChangeResultSchema,
  ChecklistItemParamsSchema,
  ChecklistSchema,
  DocumentChangeResultSchema,
  DocumentVersionSchema,
  DocumentVersionsQuerySchema,
  DownloadLinkSchema,
  FileApprovalResultSchema,
  GenerateChecklistBodySchema,
  pageOf,
  RevealedChecklistFactsSchema,
  ReviewQueueFileSchema,
  ReviewQueueQuerySchema,
  ReviewReasonBodySchema,
  StudentDocumentParamsSchema,
  StudentParamsSchema,
  UploadCompletionSchema,
  UploadTicketSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { AiGatewayDeps } from '../ai';
import type { FieldKey } from '../../platform/field-encryption';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import type { UploadCheckDependencies } from '../../platform/storage/check-upload';
import type { DocumentStorage } from '../../platform/storage/storage';
import { findActorMemberId } from '../members';
import { documentAiRoutes } from './document-ai.routes';
import {
  addChecklistItem,
  generateChecklist,
  markItemNotApplicable,
  readChecklist,
  reopenItem,
  revealChecklistFacts,
} from './checklist.service';
import { loadVisibleFile, type StaffFileWork } from './file-work';
import {
  approveDocument,
  approveFile,
  listReviewQueue,
  returnDocument,
  revokeFileApproval,
  startDocumentReview,
} from './review.service';
import {
  createDocumentDownloadLink,
  issueChecklistUploadTicket,
  listItemDocuments,
  readUploadCheck,
  receiveUpload,
} from './uploads.service';

export interface DocumentDependencies {
  storage: DocumentStorage;
  scan: UploadCheckDependencies['scan'];
  /** For the upload check's own lines: keys and reasons, never file content. */
  logger: UploadCheckDependencies['logger'];
  packs: PackLibrary;
  fieldKey: FieldKey;
  clock: () => Date;
  /** The AI gateway. Absent: AI reading reports `not_set_up` and nothing is queued. */
  ai?: AiGatewayDeps;
}

/**
 * The colleague's work context for one request.
 *
 * @param context - The handler context from tenantRoute
 * @param clock - The time source
 */
export async function staffFileWork<TBody, TQuery, TParams>(
  context: TenantHandlerContext<TBody, TQuery, TParams>,
  clock: () => Date,
): Promise<StaffFileWork> {
  const { db, actor, requestId } = context;
  return {
    db,
    actor,
    auditActor: actor,
    memberId: await findActorMemberId(db, actor),
    requestId,
    now: clock(),
  };
}

const studentResource = (result: { studentId: string }) => ({
  type: 'student',
  id: result.studentId,
});
const documentResource = (result: { documentId: string }) => ({
  type: 'document',
  id: result.documentId,
});
const itemResource = (result: { itemId: string }) => ({
  type: 'checklist_item',
  id: result.itemId,
});

function checklistRoutes(dependencies: DocumentDependencies): RegisteredRoute[] {
  const { clock } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/checklist',
      action: 'document.read',
      input: { params: StudentParamsSchema },
      output: ChecklistSchema,
      handler: async (context) =>
        readChecklist(await staffFileWork(context, clock), context.params.studentId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/checklist',
      action: 'checklist.generate',
      input: { params: StudentParamsSchema, body: GenerateChecklistBodySchema },
      output: ChecklistChangeResultSchema,
      audit: { action: 'checklist.generate', resource: studentResource },
      handler: async (context) =>
        generateChecklist(await staffFileWork(context, clock), dependencies, {
          studentId: context.params.studentId,
          body: context.body,
        }),
    }),
    tenantRoute({
      // POST, so the read runs in a transaction with its audit event (personal-data.md).
      method: 'POST',
      url: '/students/:studentId/checklist/reveal-facts',
      action: 'checklist.reveal_facts',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: StudentParamsSchema },
      output: RevealedChecklistFactsSchema,
      audit: { action: 'checklist.reveal_facts', resource: studentResource },
      handler: async (context) =>
        revealChecklistFacts(
          await staffFileWork(context, clock),
          dependencies,
          context.params.studentId,
        ),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/checklist/items',
      action: 'checklist.manage',
      input: { params: StudentParamsSchema, body: AddChecklistItemBodySchema },
      output: ChecklistItemChangeResultSchema,
      audit: { action: 'checklist_item.add', resource: itemResource },
      handler: async (context) =>
        addChecklistItem(await staffFileWork(context, clock), dependencies, {
          studentId: context.params.studentId,
          documentType: context.body.documentType,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/checklist/items/:itemId/not-applicable',
      action: 'checklist.manage',
      input: { params: ChecklistItemParamsSchema, body: ReviewReasonBodySchema },
      output: ChecklistItemChangeResultSchema,
      audit: { action: 'checklist_item.not_applicable', resource: itemResource },
      handler: async (context) =>
        markItemNotApplicable(await staffFileWork(context, clock), {
          ...context.params,
          reason: context.body.reason,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/checklist/items/:itemId/reopen',
      action: 'checklist.manage',
      input: { params: ChecklistItemParamsSchema },
      output: ChecklistItemChangeResultSchema,
      audit: { action: 'checklist_item.reopen', resource: itemResource },
      handler: async (context) => reopenItem(await staffFileWork(context, clock), context.params),
    }),
  ];
}

function uploadRoutes(dependencies: DocumentDependencies): RegisteredRoute[] {
  const { clock, storage } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/checklist/items/:itemId/documents',
      action: 'document.read',
      input: { params: ChecklistItemParamsSchema, query: DocumentVersionsQuerySchema },
      output: pageOf(DocumentVersionSchema),
      handler: async (context) => {
        const work = await staffFileWork(context, clock);
        const student = await loadVisibleFile(work, context.params.studentId);
        return listItemDocuments(work, {
          studentId: student.id,
          itemId: context.params.itemId,
          page: context.query,
        });
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/checklist/items/:itemId/upload-ticket',
      action: 'document.upload',
      input: { params: ChecklistItemParamsSchema },
      output: UploadTicketSchema,
      audit: { action: 'document.upload_start', resource: documentResource },
      handler: async (context) => {
        const work = await staffFileWork(context, clock);
        const student = await loadVisibleFile(work, context.params.studentId);
        return issueChecklistUploadTicket(work, storage, {
          studentId: student.id,
          itemId: context.params.itemId,
          uploader: { kind: 'member', memberId: work.memberId },
        });
      },
    }),
    tenantRoute({
      // Records that the file arrived and queues its check (`document.check`). Answers `pending`.
      method: 'POST',
      url: '/students/:studentId/documents/:documentId/complete',
      action: 'document.upload',
      input: { params: StudentDocumentParamsSchema },
      output: UploadCompletionSchema,
      audit: { action: 'document.upload_complete', resource: documentResource },
      handler: async (context) => {
        const work = await staffFileWork(context, clock);
        const student = await loadVisibleFile(work, context.params.studentId);
        return receiveUpload(work, {
          studentId: student.id,
          documentId: context.params.documentId,
          allowAgreement: can(work.actor.role, 'agreement.manage'),
        });
      },
    }),
    tenantRoute({
      // What the screen polls after completing an upload: pending, clean, rejected or failed.
      method: 'GET',
      url: '/students/:studentId/documents/:documentId/check',
      action: 'document.upload',
      input: { params: StudentDocumentParamsSchema },
      output: UploadCompletionSchema,
      handler: async (context) => {
        const work = await staffFileWork(context, clock);
        const student = await loadVisibleFile(work, context.params.studentId);
        return readUploadCheck(work, {
          studentId: student.id,
          documentId: context.params.documentId,
        });
      },
    }),
    tenantRoute({
      // POST, so each link is audited in a transaction: a download is a read of a document image.
      method: 'POST',
      url: '/students/:studentId/documents/:documentId/download-link',
      action: 'document.download',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: StudentDocumentParamsSchema },
      output: DownloadLinkSchema,
      audit: { action: 'document.download', resource: documentResource },
      handler: async (context) => {
        const work = await staffFileWork(context, clock);
        const student = await loadVisibleFile(work, context.params.studentId);
        return createDocumentDownloadLink(work, storage, {
          studentId: student.id,
          documentId: context.params.documentId,
        });
      },
    }),
  ];
}

function reviewRoutes(dependencies: DocumentDependencies): RegisteredRoute[] {
  const { clock } = dependencies;
  const documentDecision = (
    path: 'start-review' | 'approve',
    action: string,
    decide: typeof startDocumentReview,
  ) =>
    tenantRoute({
      method: 'POST',
      url: `/students/:studentId/documents/:documentId/${path}`,
      action: 'document.review',
      input: { params: StudentDocumentParamsSchema },
      output: DocumentChangeResultSchema,
      audit: { action, resource: documentResource },
      handler: async (context) => decide(await staffFileWork(context, clock), context.params),
    });
  return [
    tenantRoute({
      method: 'GET',
      url: '/review/files',
      action: 'review.read',
      input: { query: ReviewQueueQuerySchema },
      output: pageOf(ReviewQueueFileSchema),
      handler: async (context) =>
        listReviewQueue(await staffFileWork(context, clock), context.query),
    }),
    documentDecision('start-review', 'document.review_start', startDocumentReview),
    documentDecision('approve', 'document.approve', approveDocument),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/documents/:documentId/return',
      action: 'document.review',
      input: { params: StudentDocumentParamsSchema, body: ReviewReasonBodySchema },
      output: DocumentChangeResultSchema,
      audit: { action: 'document.return', resource: documentResource },
      handler: async (context) =>
        returnDocument(await staffFileWork(context, clock), {
          ...context.params,
          reason: context.body.reason,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/file-approval',
      action: 'file.approve',
      input: { params: StudentParamsSchema },
      output: FileApprovalResultSchema,
      audit: { action: 'file.approve', resource: studentResource },
      handler: async (context) =>
        approveFile(await staffFileWork(context, clock), context.params.studentId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/file-approval/revoke',
      action: 'file.approve',
      input: { params: StudentParamsSchema, body: ReviewReasonBodySchema },
      output: FileApprovalResultSchema,
      audit: { action: 'file.revoke', resource: studentResource },
      handler: async (context) =>
        revokeFileApproval(await staffFileWork(context, clock), {
          studentId: context.params.studentId,
          reason: context.body.reason,
        }),
    }),
  ];
}

/**
 * Document routes: the checklist, uploads, downloads, the review queue,
 * document decisions, file approval, and AI readings and findings.
 *
 * @param dependencies - Storage, scanner, logger, packs, field key and clock
 * @returns The routes, for routes.ts
 */
export function documentRoutes(dependencies: DocumentDependencies): RegisteredRoute[] {
  return [
    ...checklistRoutes(dependencies),
    ...uploadRoutes(dependencies),
    ...reviewRoutes(dependencies),
    ...documentAiRoutes(dependencies),
  ];
}
