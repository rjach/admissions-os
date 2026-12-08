import {
  ComplianceUploadCompletionSchema,
  CsvExportSchema,
  DepositChangeResultSchema,
  DownloadLinkSchema,
  GrievanceChangeResultSchema,
  LicenceChangeResultSchema,
  QualificationChangeResultSchema,
  ReportChangeResultSchema,
  UploadTicketSchema,
  type AuditFilter,
  type ComplianceDocumentSubject,
  type CreateGrievanceBodySchema,
  type CreateReportBodySchema,
  type QualificationBody,
  type RecordDepositBodySchema,
  type RecordLicenceBodySchema,
  type UpdateDepositBodySchema,
  type UpdateLicenceBodySchema,
} from '@aos/shared';
import type * as z from 'zod/mini';
import { apiRequest } from './api-client';
import { segment } from './query-string';
import { pollUploadCheck, type UploadChecker } from './upload-polling';

/*
  Changes in the compliance hub. Each is audited by the API, and every CSV
  export is audited in the same transaction as it is read. POSTs that take no
  input send {} because the API refuses an empty JSON body.
*/

const NO_INPUT = {};

export type RecordLicenceBody = z.infer<typeof RecordLicenceBodySchema>;
export type UpdateLicenceBody = z.infer<typeof UpdateLicenceBodySchema>;
export type RecordDepositBody = z.infer<typeof RecordDepositBodySchema>;
export type UpdateDepositBody = z.infer<typeof UpdateDepositBodySchema>;
export type CreateGrievanceBody = z.infer<typeof CreateGrievanceBodySchema>;
export type CreateReportBody = z.infer<typeof CreateReportBodySchema>;

/** Records a licence for an office. When the office has one, this is the renewal. Owner only. */
export function recordLicence(branchId: string, body: RecordLicenceBody) {
  return apiRequest(
    `/compliance/branches/${segment(branchId)}/licences`,
    LicenceChangeResultSchema,
    { method: 'POST', body },
  );
}

/** Corrects the current licence. Sends only what changed. */
export function updateLicence(licenceId: string, body: UpdateLicenceBody) {
  return apiRequest(`/compliance/licences/${segment(licenceId)}`, LicenceChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

export function recordDeposit(branchId: string, body: RecordDepositBody) {
  return apiRequest(
    `/compliance/branches/${segment(branchId)}/deposits`,
    DepositChangeResultSchema,
    { method: 'POST', body },
  );
}

export function updateDeposit(depositId: string, body: UpdateDepositBody) {
  return apiRequest(`/compliance/deposits/${segment(depositId)}`, DepositChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

export function addQualification(memberId: string, body: QualificationBody) {
  return apiRequest(
    `/compliance/staff/${segment(memberId)}/qualifications`,
    QualificationChangeResultSchema,
    { method: 'POST', body },
  );
}

/** Replaces the record with what the form holds. */
export function updateQualification(qualificationId: string, body: QualificationBody) {
  return apiRequest(
    `/compliance/qualifications/${segment(qualificationId)}`,
    QualificationChangeResultSchema,
    { method: 'PUT', body },
  );
}

export function removeQualification(qualificationId: string) {
  return apiRequest(
    `/compliance/qualifications/${segment(qualificationId)}`,
    QualificationChangeResultSchema,
    { method: 'DELETE' },
  );
}

// ---------- Compliance files ----------

/** A one-time permission to send one file for a licence, deposit, premises or qualification. */
export function requestComplianceUploadTicket(subject: ComplianceDocumentSubject) {
  return apiRequest('/compliance/documents/upload-ticket', UploadTicketSchema, {
    method: 'POST',
    body: subject,
  });
}

function completeComplianceUpload(documentId: string) {
  return apiRequest(
    `/compliance/documents/${segment(documentId)}/complete`,
    ComplianceUploadCompletionSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

function readComplianceUploadCheck(documentId: string, signal?: AbortSignal) {
  return apiRequest(
    `/compliance/documents/${segment(documentId)}/check`,
    ComplianceUploadCompletionSchema,
    { ...(signal ? { signal } : {}) },
  );
}

/**
 * Completes a compliance upload and waits for its check, which runs as a
 * background job. Called again after a failed check, it queues a new one.
 */
export async function completeAndCheckComplianceUpload(documentId: string, signal?: AbortSignal) {
  const completion = await completeComplianceUpload(documentId);
  if (completion.outcome !== 'pending') return completion;
  return pollUploadCheck((readSignal) => readComplianceUploadCheck(documentId, readSignal), signal);
}

/** The upload checker for compliance files. */
export const complianceUploadChecker: UploadChecker = {
  completeAndCheck: completeAndCheckComplianceUpload,
  waitForCheck: (documentId) =>
    pollUploadCheck((signal) => readComplianceUploadCheck(documentId, signal)),
};

/**
 * A link that downloads one compliance file and expires within minutes.
 * Audited per link. Use it at once; never store, cache or share it.
 */
export function createComplianceDownloadLink(documentId: string) {
  return apiRequest(
    `/compliance/documents/${segment(documentId)}/download-link`,
    DownloadLinkSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

// ---------- Grievances ----------

/** Anyone on staff records a complaint. */
export function createGrievance(body: CreateGrievanceBody) {
  return apiRequest('/grievances', GrievanceChangeResultSchema, { method: 'POST', body });
}

/** Adds a step. Steps are never changed or removed. */
export function addGrievanceStep(grievanceId: string, text: string) {
  return apiRequest(`/grievances/${segment(grievanceId)}/steps`, GrievanceChangeResultSchema, {
    method: 'POST',
    body: { text },
  });
}

export function assignGrievance(grievanceId: string, memberId: string) {
  return apiRequest(`/grievances/${segment(grievanceId)}/assign`, GrievanceChangeResultSchema, {
    method: 'POST',
    body: { memberId },
  });
}

/** Moves to in progress or closed. Resolving needs a resolution: see resolveGrievance. */
export function changeGrievanceStatus(
  grievanceId: string,
  body: { status: 'in_progress' | 'closed'; note?: string },
) {
  return apiRequest(`/grievances/${segment(grievanceId)}/status`, GrievanceChangeResultSchema, {
    method: 'POST',
    body,
  });
}

export function resolveGrievance(
  grievanceId: string,
  body: { resolution: string; resolvedOn: string },
) {
  return apiRequest(`/grievances/${segment(grievanceId)}/resolve`, GrievanceChangeResultSchema, {
    method: 'POST',
    body,
  });
}

// ---------- Reports and exports ----------

/** Saves a frozen snapshot of the report for the period. */
export function createReport(body: CreateReportBody) {
  return apiRequest('/compliance/reports', ReportChangeResultSchema, { method: 'POST', body });
}

export function markReportSubmitted(
  reportId: string,
  body: { submittedOn: string; submissionReference: string },
) {
  return apiRequest(
    `/compliance/reports/${segment(reportId)}/submitted`,
    ReportChangeResultSchema,
    { method: 'POST', body },
  );
}

export function exportReport(reportId: string) {
  return apiRequest(`/compliance/reports/${segment(reportId)}/export`, CsvExportSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Invoices, receipts, refunds and remittances for a period, for the auditor. */
export function exportFeeLedger(body: { periodStart: string; periodEnd: string }) {
  return apiRequest('/compliance/fee-ledger/export', CsvExportSchema, { method: 'POST', body });
}

/** The filtered audit log as CSV, capped by the API. */
export function exportAuditEvents(filter: AuditFilter) {
  return apiRequest('/audit-events/export', CsvExportSchema, { method: 'POST', body: filter });
}
