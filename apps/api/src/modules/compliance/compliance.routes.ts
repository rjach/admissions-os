import {
  AddGrievanceStepBodySchema,
  AssignGrievanceBodySchema,
  BranchComplianceSchema,
  BranchParamsSchema,
  ChangeGrievanceStatusBodySchema,
  ComplianceBoardSchema,
  ComplianceDocumentListQuerySchema,
  ComplianceDocumentParamsSchema,
  ComplianceDocumentSchema,
  ComplianceDocumentSubjectSchema,
  ComplianceReportSchema,
  ComplianceUploadCompletionSchema,
  CreateGrievanceBodySchema,
  CreateReportBodySchema,
  CsvExportSchema,
  DepositChangeResultSchema,
  DepositParamsSchema,
  DepositRequirementSchema,
  DepositSchema,
  DownloadLinkSchema,
  GrievanceChangeResultSchema,
  GrievanceListItemSchema,
  GrievanceListQuerySchema,
  GrievanceParamsSchema,
  GrievanceSchema,
  GrievanceStepSchema,
  LedgerPeriodBodySchema,
  LicenceChangeResultSchema,
  LicenceParamsSchema,
  LicenceSchema,
  MarkReportSubmittedBodySchema,
  MemberParamsSchema,
  PageQuerySchema,
  pageOf,
  QualificationBodySchema,
  QualificationChangeResultSchema,
  QualificationParamsSchema,
  RecordDepositBodySchema,
  RecordLicenceBodySchema,
  ReportChangeResultSchema,
  ReportListItemSchema,
  ReportParamsSchema,
  ReportPeriodQuerySchema,
  ReportPreviewSchema,
  ResolveGrievanceBodySchema,
  StaffRegisterEntrySchema,
  UpdateDepositBodySchema,
  UpdateLicenceBodySchema,
  UploadTicketSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import type { DocumentStorage } from '../../platform/storage/storage';
import { findActorMemberId } from '../members';
import { readComplianceBoard } from './board.service';
import {
  createComplianceDownloadLink,
  issueComplianceUploadTicket,
  listComplianceDocuments,
  readComplianceUploadCheck,
  receiveComplianceUpload,
} from './compliance-documents.service';
import { retryableChange, type ComplianceWork } from './compliance-work';
import {
  addGrievanceNote,
  assignGrievance,
  changeGrievanceStatus,
  createGrievance,
  listGrievances,
  listGrievanceSteps,
  readGrievance,
  resolveGrievance,
} from './grievances.service';
import {
  depositRequirement,
  listBranchCompliance,
  listDepositHistory,
  listLicenceHistory,
  recordDeposit,
  recordLicence,
  updateDeposit,
  updateLicence,
} from './licences.service';
import {
  createReport,
  exportFeeLedger,
  exportReport,
  listReports,
  markReportSubmitted,
  previewReport,
  readReport,
} from './reports.service';
import {
  addQualification,
  listStaffRegister,
  removeQualification,
  updateQualification,
} from './staff.service';

export interface ComplianceDependencies {
  storage: DocumentStorage;
  packs: PackLibrary;
  clock: () => Date;
}

type WorkFor = <TBody, TQuery, TParams>(
  context: TenantHandlerContext<TBody, TQuery, TParams>,
) => Promise<ComplianceWork>;

const resource = (type: string, key: string) => (output: Record<string, unknown>) => ({
  type,
  id: String(output[key]),
});
const licenceResource = resource('branch_licence', 'licenceId');
const depositResource = resource('branch_deposit', 'depositId');
const qualificationResource = resource('staff_qualification', 'qualificationId');
const grievanceResource = resource('grievance', 'grievanceId');
const documentResource = resource('document', 'documentId');
const reportResource = resource('compliance_report', 'reportId');
const organisationResource = resource('organisation', 'organisationId');

function boardAndOfficeRoutes(work: WorkFor, dependencies: ComplianceDependencies) {
  return [
    tenantRoute({
      method: 'GET',
      url: '/compliance/board',
      action: 'compliance.read',
      output: ComplianceBoardSchema,
      handler: async (context) => readComplianceBoard(await work(context)),
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/branches',
      action: 'compliance.read',
      input: { query: PageQuerySchema },
      output: pageOf(BranchComplianceSchema),
      handler: async (context) => listBranchCompliance(await work(context), context.query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/deposit-requirement',
      action: 'compliance.read',
      output: DepositRequirementSchema,
      handler: () => Promise.resolve(depositRequirement(dependencies.packs)),
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/branches/:branchId/licences',
      action: 'compliance.read',
      input: { params: BranchParamsSchema, query: PageQuerySchema },
      output: pageOf(LicenceSchema),
      handler: async (context) =>
        listLicenceHistory(await work(context), context.params.branchId, context.query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/branches/:branchId/licences',
      action: 'licence.manage',
      input: { params: BranchParamsSchema, body: RecordLicenceBodySchema },
      output: LicenceChangeResultSchema,
      audit: { action: 'licence.record', resource: licenceResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          recordLicence(changeWork, context.params.branchId, context.body),
        );
      },
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/compliance/licences/:licenceId',
      action: 'licence.manage',
      input: { params: LicenceParamsSchema, body: UpdateLicenceBodySchema },
      output: LicenceChangeResultSchema,
      audit: { action: 'licence.update', resource: licenceResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          updateLicence(changeWork, context.params.licenceId, context.body),
        );
      },
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/branches/:branchId/deposits',
      action: 'compliance.read',
      input: { params: BranchParamsSchema, query: PageQuerySchema },
      output: pageOf(DepositSchema),
      handler: async (context) =>
        listDepositHistory(await work(context), context.params.branchId, context.query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/branches/:branchId/deposits',
      action: 'licence.manage',
      input: { params: BranchParamsSchema, body: RecordDepositBodySchema },
      output: DepositChangeResultSchema,
      audit: { action: 'deposit.record', resource: depositResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          recordDeposit(changeWork, context.params.branchId, context.body),
        );
      },
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/compliance/deposits/:depositId',
      action: 'licence.manage',
      input: { params: DepositParamsSchema, body: UpdateDepositBodySchema },
      output: DepositChangeResultSchema,
      audit: { action: 'deposit.update', resource: depositResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          updateDeposit(changeWork, context.params.depositId, context.body),
        );
      },
    }),
  ];
}

function staffRoutes(work: WorkFor) {
  return [
    tenantRoute({
      method: 'GET',
      url: '/compliance/staff',
      action: 'staff_register.read',
      input: { query: PageQuerySchema },
      output: pageOf(StaffRegisterEntrySchema),
      handler: async (context) => listStaffRegister(await work(context), context.query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/staff/:memberId/qualifications',
      action: 'staff_register.manage',
      input: { params: MemberParamsSchema, body: QualificationBodySchema },
      output: QualificationChangeResultSchema,
      audit: { action: 'staff_qualification.add', resource: qualificationResource },
      handler: async (context) =>
        addQualification(await work(context), context.params.memberId, context.body),
    }),
    tenantRoute({
      method: 'PUT',
      url: '/compliance/qualifications/:qualificationId',
      action: 'staff_register.manage',
      input: { params: QualificationParamsSchema, body: QualificationBodySchema },
      output: QualificationChangeResultSchema,
      audit: { action: 'staff_qualification.update', resource: qualificationResource },
      handler: async (context) =>
        updateQualification(await work(context), context.params.qualificationId, context.body),
    }),
    tenantRoute({
      method: 'DELETE',
      url: '/compliance/qualifications/:qualificationId',
      action: 'staff_register.manage',
      input: { params: QualificationParamsSchema },
      output: QualificationChangeResultSchema,
      audit: { action: 'staff_qualification.remove', resource: qualificationResource },
      handler: async (context) =>
        removeQualification(await work(context), context.params.qualificationId),
    }),
  ];
}

/**
 * Anyone may record a grievance. Reading and adding notes pass the pipeline
 * for every role (`grievance.work_assigned`); the service shows a person only
 * the grievances assigned to them unless they manage grievances.
 */
function grievanceRoutes(work: WorkFor) {
  return [
    tenantRoute({
      method: 'POST',
      url: '/grievances',
      action: 'grievance.create',
      input: { body: CreateGrievanceBodySchema },
      output: GrievanceChangeResultSchema,
      audit: { action: 'grievance.create', resource: grievanceResource },
      handler: async (context) => createGrievance(await work(context), context.body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/grievances',
      action: 'grievance.work_assigned',
      input: { query: GrievanceListQuerySchema },
      output: pageOf(GrievanceListItemSchema),
      handler: async (context) => listGrievances(await work(context), context.query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/grievances/:grievanceId',
      action: 'grievance.work_assigned',
      input: { params: GrievanceParamsSchema },
      output: GrievanceSchema,
      handler: async (context) => readGrievance(await work(context), context.params.grievanceId),
    }),
    tenantRoute({
      method: 'GET',
      url: '/grievances/:grievanceId/steps',
      action: 'grievance.work_assigned',
      input: { params: GrievanceParamsSchema, query: PageQuerySchema },
      output: pageOf(GrievanceStepSchema),
      handler: async (context) =>
        listGrievanceSteps(await work(context), context.params.grievanceId, context.query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/grievances/:grievanceId/steps',
      action: 'grievance.work_assigned',
      input: { params: GrievanceParamsSchema, body: AddGrievanceStepBodySchema },
      output: GrievanceChangeResultSchema,
      audit: { action: 'grievance.add_note', resource: grievanceResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          addGrievanceNote(changeWork, context.params.grievanceId, context.body.text),
        );
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/grievances/:grievanceId/assign',
      action: 'grievance.manage',
      input: { params: GrievanceParamsSchema, body: AssignGrievanceBodySchema },
      output: GrievanceChangeResultSchema,
      audit: { action: 'grievance.assign', resource: grievanceResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          assignGrievance(changeWork, context.params.grievanceId, context.body.memberId),
        );
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/grievances/:grievanceId/status',
      action: 'grievance.manage',
      input: { params: GrievanceParamsSchema, body: ChangeGrievanceStatusBodySchema },
      output: GrievanceChangeResultSchema,
      audit: { action: 'grievance.change_status', resource: grievanceResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          changeGrievanceStatus(changeWork, context.params.grievanceId, context.body),
        );
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/grievances/:grievanceId/resolve',
      action: 'grievance.manage',
      input: { params: GrievanceParamsSchema, body: ResolveGrievanceBodySchema },
      output: GrievanceChangeResultSchema,
      audit: { action: 'grievance.resolve', resource: grievanceResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          resolveGrievance(changeWork, context.params.grievanceId, context.body),
        );
      },
    }),
  ];
}

/**
 * Compliance files. The pipeline lets managers through (`compliance.read`);
 * the service then asks for the permission of the record the file belongs to.
 */
function complianceDocumentRoutes(work: WorkFor, storage: DocumentStorage) {
  return [
    tenantRoute({
      method: 'GET',
      url: '/compliance/documents',
      action: 'compliance.read',
      input: { query: ComplianceDocumentListQuerySchema },
      output: pageOf(ComplianceDocumentSchema),
      handler: async (context) => listComplianceDocuments(await work(context), context.query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/documents/upload-ticket',
      action: 'compliance.read',
      input: { body: ComplianceDocumentSubjectSchema },
      output: UploadTicketSchema,
      audit: { action: 'compliance_document.upload_start', resource: documentResource },
      handler: async (context) =>
        issueComplianceUploadTicket(await work(context), storage, context.body),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/documents/:documentId/complete',
      action: 'compliance.read',
      input: { params: ComplianceDocumentParamsSchema },
      output: ComplianceUploadCompletionSchema,
      audit: { action: 'compliance_document.upload_complete', resource: documentResource },
      handler: async (context) =>
        receiveComplianceUpload(await work(context), context.params.documentId),
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/documents/:documentId/check',
      action: 'compliance.read',
      input: { params: ComplianceDocumentParamsSchema },
      output: ComplianceUploadCompletionSchema,
      handler: async (context) =>
        readComplianceUploadCheck(await work(context), context.params.documentId),
    }),
    tenantRoute({
      // POST, so every link is created in a transaction with its audit event.
      method: 'POST',
      url: '/compliance/documents/:documentId/download-link',
      action: 'compliance.read',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: ComplianceDocumentParamsSchema },
      output: DownloadLinkSchema,
      audit: { action: 'compliance_document.download', resource: documentResource },
      handler: async (context) =>
        createComplianceDownloadLink(await work(context), storage, context.params.documentId),
    }),
  ];
}

function reportRoutes(work: WorkFor) {
  return [
    tenantRoute({
      method: 'GET',
      url: '/compliance/reports/preview',
      action: 'compliance_report.manage',
      input: { query: ReportPeriodQuerySchema },
      output: ReportPreviewSchema,
      handler: async (context) => previewReport(await work(context), context.query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/reports',
      action: 'compliance_report.manage',
      input: { body: CreateReportBodySchema },
      output: ReportChangeResultSchema,
      audit: { action: 'compliance_report.create', resource: reportResource },
      handler: async (context) => createReport(await work(context), context.body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/reports',
      action: 'compliance_report.manage',
      input: { query: PageQuerySchema },
      output: pageOf(ReportListItemSchema),
      handler: async (context) => listReports(await work(context), context.query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/compliance/reports/:reportId',
      action: 'compliance_report.manage',
      input: { params: ReportParamsSchema },
      output: ComplianceReportSchema,
      handler: async (context) => readReport(await work(context), context.params.reportId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/reports/:reportId/submitted',
      action: 'compliance_report.manage',
      input: { params: ReportParamsSchema, body: MarkReportSubmittedBodySchema },
      output: ReportChangeResultSchema,
      audit: { action: 'compliance_report.mark_submitted', resource: reportResource },
      handler: async (context) => {
        const changeWork = await work(context);
        return retryableChange(() =>
          markReportSubmitted(changeWork, context.params.reportId, context.body),
        );
      },
    }),
    tenantRoute({
      // POST: the export is audited in the same transaction as it is read.
      method: 'POST',
      url: '/compliance/reports/:reportId/export',
      action: 'compliance_report.manage',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { params: ReportParamsSchema },
      output: CsvExportSchema,
      audit: { action: 'compliance_report.export', resource: reportResource },
      handler: async (context) => exportReport(await work(context), context.params.reportId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/compliance/fee-ledger/export',
      action: 'compliance_report.manage',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { body: LedgerPeriodBodySchema },
      output: CsvExportSchema,
      audit: { action: 'fee_ledger.export', resource: organisationResource },
      handler: async (context) => ({
        ...(await exportFeeLedger(await work(context), context.body)),
        // For the audit event only; the output schema drops it.
        organisationId: context.actor.orgId,
      }),
    }),
  ];
}

/**
 * The compliance hub's routes (Release 1 plan, area 7).
 *
 * @param dependencies - Storage for compliance files, the packs and the clock
 * @returns The routes, for routes.ts
 */
export function complianceRoutes(dependencies: ComplianceDependencies): RegisteredRoute[] {
  const { clock } = dependencies;
  const work: WorkFor = async (context) => ({
    db: context.db,
    actor: context.actor,
    memberId: await findActorMemberId(context.db, context.actor),
    now: clock(),
    requestId: context.requestId,
  });
  return [
    ...boardAndOfficeRoutes(work, dependencies),
    ...staffRoutes(work),
    ...grievanceRoutes(work),
    ...complianceDocumentRoutes(work, dependencies.storage),
    ...reportRoutes(work),
  ];
}
