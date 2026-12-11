import {
  ChangePortalLanguageBodySchema,
  CreateDataRequestBodySchema,
  DataRequestChangeResultSchema,
  DataRequestDecisionResultSchema,
  DataRequestDecisionBodySchema,
  DataRequestListQuerySchema,
  DataRequestParamsSchema,
  DataRequestSchema,
  PageQuerySchema,
  pageOf,
  PortalAgreementParamsSchema,
  PortalAgreementSchema,
  PortalAgreementSignedSchema,
  PortalApplicationsSchema,
  PortalChecklistItemParamsSchema,
  PortalChecklistSchema,
  PortalComplaintBodySchema,
  PortalComplaintResultSchema,
  PortalDocumentParamsSchema,
  PortalHomeSchema,
  PortalMessageBodySchema,
  PortalMessageChangeResultSchema,
  PortalMessageListQuerySchema,
  PortalMessageSchema,
  PortalPaymentsSchema,
  PortalPrivacyExportSchema,
  PortalPrivacySchema,
  PortalProfileChangeResultSchema,
  PortalProfileSchema,
  PortalSponsorListSchema,
  RevealedVisaHistorySchema,
  SignPortalAgreementBodySchema,
  StaffPortalMessageSchema,
  StaffStudentProfileSchema,
  StudentParamsSchema,
  UpdatePortalProfileBodySchema,
  UploadCompletionSchema,
  UploadTicketSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { FieldKey } from '../../platform/field-encryption';
import type { PortalRoutes } from '../../platform/http/portal-route';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import type { DocumentStorage } from '../../platform/storage/storage';
import { recordPortalComplaint } from '../compliance';
import {
  completeOwnUpload,
  issueOwnUploadTicket,
  portalFileWork,
  readOwnAgreement,
  readOwnChecklist,
  readOwnUploadCheck,
  readSponsorList,
  signOwnAgreement,
} from '../documents';
import { findActorMemberId } from '../members';
import {
  createOwnDataRequest,
  decideDataRequest,
  listDataRequests,
  listStudentDataRequests,
} from './data-requests.service';
import {
  listOwnMessages,
  listStudentMessages,
  replyToStudent,
  sendOwnMessage,
} from './portal-messages.service';
import {
  changeOwnLanguage,
  readOwnProfile,
  readStaffProfile,
  revealVisaHistory,
  saveOwnProfile,
} from './portal-profile.service';
import {
  exportOwnData,
  readOwnApplications,
  readOwnHome,
  readOwnPayments,
  readOwnPrivacy,
} from './portal-records.service';

const studentResource = (result: { studentId: string }) => ({
  type: 'student',
  id: result.studentId,
});
const documentResource = (result: { documentId: string }) => ({
  type: 'document',
  id: result.documentId,
});
const messageResource = (result: { messageId: string }) => ({
  type: 'portal_message',
  id: result.messageId,
});
const dataRequestResource = (result: { dataRequestId: string }) => ({
  type: 'data_request',
  id: result.dataRequestId,
});

export interface PortalRecordDependencies {
  clock: () => Date;
  routes: PortalRoutes;
  storage: DocumentStorage;
  packs: PackLibrary;
  fieldKey: FieldKey;
}

function profileRoutes(dependencies: PortalRecordDependencies): RegisteredRoute[] {
  const { portalRoute } = dependencies.routes;
  const { fieldKey } = dependencies;
  return [
    portalRoute({
      method: 'GET',
      url: '/portal/home',
      output: PortalHomeSchema,
      handler: ({ db, student }) => readOwnHome(db, student),
    }),
    portalRoute({
      // Audited: it opens the sealed visa history, even though it is the student's own.
      method: 'GET',
      url: '/portal/profile',
      output: PortalProfileSchema,
      audit: { action: 'student_profile.read_own', resource: studentResource },
      handler: ({ db, student }) => readOwnProfile(db, fieldKey, student),
    }),
    portalRoute({
      method: 'PUT',
      url: '/portal/profile',
      input: { body: UpdatePortalProfileBodySchema },
      output: PortalProfileChangeResultSchema,
      audit: { action: 'student_profile.update', resource: studentResource },
      handler: ({ db, student, body }) => saveOwnProfile(db, fieldKey, student, body),
    }),
    portalRoute({
      method: 'PATCH',
      url: '/portal/profile/language',
      // Open while suspended: only the language the portal is shown in.
      allowedWhileSuspended: true,
      input: { body: ChangePortalLanguageBodySchema },
      output: PortalProfileChangeResultSchema,
      audit: { action: 'student.language_change', resource: studentResource },
      handler: ({ db, student, body }) => changeOwnLanguage(db, student, body.preferredLanguage),
    }),
  ];
}

function documentRoutes(dependencies: PortalRecordDependencies): RegisteredRoute[] {
  const { portalRoute } = dependencies.routes;
  const { clock, storage, packs } = dependencies;
  return [
    portalRoute({
      method: 'GET',
      url: '/portal/documents',
      output: PortalChecklistSchema,
      handler: ({ db, student }) => readOwnChecklist(db, student.studentId),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/documents/:checklistItemId/uploads',
      input: { params: PortalChecklistItemParamsSchema },
      output: UploadTicketSchema,
      audit: { action: 'document.upload_start', resource: documentResource },
      handler: ({ db, student, params, requestId }) =>
        issueOwnUploadTicket(portalFileWork(db, student, requestId, clock()), storage, {
          studentId: student.studentId,
          itemId: params.checklistItemId,
        }),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/documents/uploads/:documentId/complete',
      input: { params: PortalDocumentParamsSchema },
      output: UploadCompletionSchema,
      audit: { action: 'document.upload_complete', resource: documentResource },
      handler: ({ db, student, params, requestId }) =>
        completeOwnUpload(portalFileWork(db, student, requestId, clock()), {
          studentId: student.studentId,
          documentId: params.documentId,
        }),
    }),
    portalRoute({
      method: 'GET',
      url: '/portal/documents/uploads/:documentId/check',
      input: { params: PortalDocumentParamsSchema },
      output: UploadCompletionSchema,
      handler: ({ db, student, params, requestId }) =>
        readOwnUploadCheck(portalFileWork(db, student, requestId, clock()), {
          studentId: student.studentId,
          documentId: params.documentId,
        }),
    }),
    portalRoute({
      method: 'GET',
      url: '/portal/sponsor-list',
      output: PortalSponsorListSchema,
      handler: ({ db, student }) => readSponsorList(db, packs, student.studentId),
    }),
    portalRoute({
      method: 'GET',
      url: '/portal/agreement',
      output: PortalAgreementSchema,
      handler: ({ db, student }) => readOwnAgreement(db, student.studentId),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/agreement/:agreementId/sign',
      input: { params: PortalAgreementParamsSchema, body: SignPortalAgreementBodySchema },
      output: PortalAgreementSignedSchema,
      audit: {
        action: 'agreement.sign',
        resource: (result) => ({ type: 'agreement', id: result.agreementId }),
      },
      handler: ({ db, student, params, body, requestId }) =>
        signOwnAgreement(portalFileWork(db, student, requestId, clock()), student, {
          agreementId: params.agreementId,
          typedName: body.typedName,
        }),
    }),
  ];
}

function accountRoutes(dependencies: PortalRecordDependencies): RegisteredRoute[] {
  const { portalRoute } = dependencies.routes;
  const { clock, fieldKey } = dependencies;
  return [
    portalRoute({
      method: 'GET',
      url: '/portal/payments',
      output: PortalPaymentsSchema,
      handler: ({ db, student }) => readOwnPayments(db, student.studentId),
    }),
    portalRoute({
      method: 'GET',
      url: '/portal/applications',
      output: PortalApplicationsSchema,
      handler: ({ db, student }) => readOwnApplications(db, student.studentId),
    }),
    portalRoute({
      // Lists the conversation and marks the consultancy's messages on the page as read.
      method: 'GET',
      url: '/portal/messages',
      input: { query: PortalMessageListQuerySchema },
      output: pageOf(PortalMessageSchema),
      handler: ({ db, student, query }) => listOwnMessages(db, student.studentId, query, clock()),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/messages',
      input: { body: PortalMessageBodySchema },
      output: PortalMessageChangeResultSchema,
      audit: { action: 'portal_message.send', resource: messageResource },
      handler: ({ db, student, body }) => sendOwnMessage(db, student, body.body, clock()),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/complaints',
      // Open while suspended: a complaint about the consultancy is never blocked.
      allowedWhileSuspended: true,
      input: { body: PortalComplaintBodySchema },
      output: PortalComplaintResultSchema,
      audit: {
        action: 'grievance.create',
        resource: (result) => ({ type: 'grievance', id: result.grievanceId }),
      },
      handler: ({ db, student, body }) => recordPortalComplaint(db, student, body.summary, clock()),
    }),
    portalRoute({
      method: 'GET',
      url: '/portal/privacy',
      output: PortalPrivacySchema,
      handler: ({ db, student }) => readOwnPrivacy(db, student.studentId),
    }),
    portalRoute({
      // Audited: a copy of everything held about the student leaves the system.
      method: 'GET',
      url: '/portal/privacy/export',
      output: PortalPrivacyExportSchema,
      audit: { action: 'privacy.export', resource: studentResource },
      handler: ({ db, directory, student }) =>
        exportOwnData(db, directory, fieldKey, student, clock()),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/privacy/requests',
      // Open while suspended: a data request is the student's right whatever the account's state.
      allowedWhileSuspended: true,
      input: { body: CreateDataRequestBodySchema },
      output: DataRequestChangeResultSchema,
      audit: { action: 'data_request.create', resource: dataRequestResource },
      handler: ({ db, student, body }) => createOwnDataRequest(db, student, body),
    }),
  ];
}

/**
 * The student portal's record routes: home, profile, documents, sponsor
 * list, agreement, payments, applications, help and privacy. Every one acts
 * on the session's own student.
 *
 * @param dependencies - Clock, portal route declarations, storage, packs and the field key
 * @returns The routes, for the portal module's route list
 */
export function studentRecordRoutes(dependencies: PortalRecordDependencies): RegisteredRoute[] {
  return [
    ...profileRoutes(dependencies),
    ...documentRoutes(dependencies),
    ...accountRoutes(dependencies),
  ];
}

export interface StaffRecordDependencies {
  clock: () => Date;
  fieldKey: FieldKey;
}

/**
 * What staff see of the portal on the student record and in the compliance
 * hub: the profile (visa history masked, with an audited reveal), messages
 * with the student, and correction and deletion requests.
 *
 * @param dependencies - Clock and field key
 * @returns The routes, for the portal module's route list
 */
export function staffRecordRoutes(dependencies: StaffRecordDependencies): RegisteredRoute[] {
  const { clock, fieldKey } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/profile',
      action: 'student.read',
      input: { params: StudentParamsSchema },
      output: StaffStudentProfileSchema,
      handler: async ({ db, actor, params }) =>
        readStaffProfile(db, actor, await findActorMemberId(db, actor), params.studentId),
    }),
    tenantRoute({
      // POST, so the read runs in a transaction with its audit event (personal-data.md).
      method: 'POST',
      url: '/students/:studentId/profile/reveal-visa-history',
      action: 'student.reveal_sensitive',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: StudentParamsSchema },
      output: RevealedVisaHistorySchema,
      audit: { action: 'student_profile.reveal_visa_history', resource: studentResource },
      handler: async ({ db, actor, params }) =>
        revealVisaHistory(
          db,
          actor,
          await findActorMemberId(db, actor),
          fieldKey,
          params.studentId,
        ),
    }),
    tenantRoute({
      // Lists the conversation and marks the student's messages on the page as read.
      method: 'GET',
      url: '/students/:studentId/messages',
      action: 'portal.message',
      input: { params: StudentParamsSchema, query: PageQuerySchema },
      output: pageOf(StaffPortalMessageSchema),
      handler: async ({ db, actor, params, query }) =>
        listStudentMessages(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          { studentId: params.studentId, page: query },
          clock(),
        ),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/messages',
      action: 'portal.message',
      input: { params: StudentParamsSchema, body: PortalMessageBodySchema },
      output: PortalMessageChangeResultSchema,
      audit: { action: 'portal_message.reply', resource: messageResource },
      handler: async ({ db, actor, params, body }) =>
        replyToStudent(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          { studentId: params.studentId, body: body.body },
        ),
    }),
    tenantRoute({
      method: 'GET',
      url: '/data-requests',
      action: 'data_request.manage',
      input: { query: DataRequestListQuerySchema },
      output: pageOf(DataRequestSchema),
      handler: ({ db, query }) => listDataRequests(db, query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/data-requests',
      action: 'data_request.manage',
      input: { params: StudentParamsSchema, query: PageQuerySchema },
      output: pageOf(DataRequestSchema),
      handler: async ({ db, actor, params, query }) =>
        listStudentDataRequests(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          { studentId: params.studentId, page: query },
        ),
    }),
    tenantRoute({
      method: 'POST',
      url: '/data-requests/:dataRequestId/decide',
      action: 'data_request.manage',
      // Open while suspended: a student's data request is answered whatever the account's state.
      allowedWhileSuspended: true,
      input: { params: DataRequestParamsSchema, body: DataRequestDecisionBodySchema },
      output: DataRequestDecisionResultSchema,
      audit: { action: 'data_request.decide', resource: dataRequestResource },
      handler: async ({ db, actor, params, body }) =>
        decideDataRequest(
          db,
          await findActorMemberId(db, actor),
          { dataRequestId: params.dataRequestId, status: body.status, note: body.note },
          clock(),
        ),
    }),
  ];
}
