import {
  AuditEventSchema,
  BranchComplianceSchema,
  ComplianceBoardSchema,
  ComplianceDocumentSchema,
  ComplianceReportSchema,
  DepositRequirementSchema,
  DepositSchema,
  GrievanceListItemSchema,
  GrievanceSchema,
  GrievanceStepSchema,
  LicenceSchema,
  pageOf,
  ReportListItemSchema,
  ReportPreviewSchema,
  StaffRegisterEntrySchema,
  StudentListItemSchema,
  type AuditFilter,
  type ComplianceDocumentPurpose,
  type GrievanceStatus,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  Reads for the compliance hub (Release 1, area 7): the board, licences and
  deposits, the staff register, grievances, reports and the audit log.
  Changes are in compliance-actions.ts.
*/

const BranchCompliancePageSchema = pageOf(BranchComplianceSchema);
const LicencePageSchema = pageOf(LicenceSchema);
const DepositPageSchema = pageOf(DepositSchema);
const StaffPageSchema = pageOf(StaffRegisterEntrySchema);
const ComplianceDocumentPageSchema = pageOf(ComplianceDocumentSchema);
const GrievancePageSchema = pageOf(GrievanceListItemSchema);
const GrievanceStepPageSchema = pageOf(GrievanceStepSchema);
const ReportPageSchema = pageOf(ReportListItemSchema);
const AuditEventPageSchema = pageOf(AuditEventSchema);
const StudentPageSchema = pageOf(StudentListItemSchema);

/** Names offered while searching for a complainant. */
const STUDENT_SEARCH_SIZE = 20;
/** The board shows the last saved report only. */
const LATEST_REPORT_SIZE = 1;

export type ReportKind = 'quarterly' | 'annual';

export interface ReportPeriod {
  kind: ReportKind;
  periodStart: string;
  periodEnd: string;
}

export const complianceKeys = {
  all: () => ['compliance'] as const,
  board: () => [...complianceKeys.all(), 'board'] as const,
  offices: () => [...complianceKeys.all(), 'offices'] as const,
  depositRequirement: () => [...complianceKeys.all(), 'deposit-requirement'] as const,
  licenceHistory: (branchId: string) =>
    [...complianceKeys.offices(), 'licences', branchId] as const,
  depositHistory: (branchId: string) =>
    [...complianceKeys.offices(), 'deposits', branchId] as const,
  documents: (purpose: ComplianceDocumentPurpose, subjectId: string) =>
    [...complianceKeys.all(), 'documents', purpose, subjectId] as const,
  staff: () => [...complianceKeys.all(), 'staff'] as const,
  grievances: () => [...complianceKeys.all(), 'grievances'] as const,
  grievanceList: (status?: GrievanceStatus) =>
    [...complianceKeys.grievances(), 'list', status ?? 'all'] as const,
  grievance: (grievanceId: string) =>
    [...complianceKeys.grievances(), 'detail', grievanceId] as const,
  grievanceSteps: (grievanceId: string) =>
    [...complianceKeys.grievances(), 'steps', grievanceId] as const,
  studentSearch: (text: string) => [...complianceKeys.all(), 'student-search', text] as const,
  reports: () => [...complianceKeys.all(), 'reports'] as const,
  reportList: () => [...complianceKeys.reports(), 'list'] as const,
  latestReport: () => [...complianceKeys.reports(), 'latest'] as const,
  report: (reportId: string) => [...complianceKeys.reports(), 'detail', reportId] as const,
  preview: (period: ReportPeriod) => [...complianceKeys.reports(), 'preview', period] as const,
  audit: (filter: AuditFilter) => [...complianceKeys.all(), 'audit', filter] as const,
};

function cursorPaged<TPage extends { nextCursor: string | null }>(
  queryKey: readonly unknown[],
  load: (cursor: string | null, signal: AbortSignal) => Promise<TPage>,
) {
  return infiniteQueryOptions({
    queryKey,
    queryFn: ({ pageParam, signal }) => load(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** The flags and each office's licence and deposit status, computed when it loads. */
export const boardQueryOptions = queryOptions({
  queryKey: complianceKeys.board(),
  queryFn: ({ signal }) => apiRequest('/compliance/board', ComplianceBoardSchema, { signal }),
});

/** The last saved report, for the board. Owner only. */
export const latestReportQueryOptions = queryOptions({
  queryKey: complianceKeys.latestReport(),
  queryFn: ({ signal }) =>
    apiRequest(withQuery('/compliance/reports', { limit: LATEST_REPORT_SIZE }), ReportPageSchema, {
      signal,
    }),
});

/** Each office in the person's scope with its current licence and deposit. */
export const officesQueryOptions = cursorPaged(complianceKeys.offices(), (cursor, signal) =>
  apiRequest(withQuery('/compliance/branches', { cursor }), BranchCompliancePageSchema, {
    signal,
  }),
);

/** What the regulator asks per office, from the country pack, with its source. */
export const depositRequirementQueryOptions = queryOptions({
  queryKey: complianceKeys.depositRequirement(),
  queryFn: ({ signal }) =>
    apiRequest('/compliance/deposit-requirement', DepositRequirementSchema, { signal }),
});

/** Every licence an office has had, newest first. */
export function licenceHistoryQueryOptions(branchId: string) {
  return cursorPaged(complianceKeys.licenceHistory(branchId), (cursor, signal) =>
    apiRequest(
      withQuery(`/compliance/branches/${segment(branchId)}/licences`, { cursor }),
      LicencePageSchema,
      { signal },
    ),
  );
}

/** Every deposit an office has had, newest first. */
export function depositHistoryQueryOptions(branchId: string) {
  return cursorPaged(complianceKeys.depositHistory(branchId), (cursor, signal) =>
    apiRequest(
      withQuery(`/compliance/branches/${segment(branchId)}/deposits`, { cursor }),
      DepositPageSchema,
      { signal },
    ),
  );
}

/** Files kept for one licence, deposit, office's premises or qualification. */
export function complianceDocumentsQueryOptions(
  purpose: ComplianceDocumentPurpose,
  subjectId: string,
) {
  return cursorPaged(complianceKeys.documents(purpose, subjectId), (cursor, signal) =>
    apiRequest(
      withQuery('/compliance/documents', { purpose, subjectId, cursor }),
      ComplianceDocumentPageSchema,
      { signal },
    ),
  );
}

/** Colleagues with their degree and training records and active student counts. */
export const staffRegisterQueryOptions = cursorPaged(complianceKeys.staff(), (cursor, signal) =>
  apiRequest(withQuery('/compliance/staff', { cursor }), StaffPageSchema, { signal }),
);

/** Grievances the person may read: a manager's branches, or those assigned to them. */
export function grievanceListQueryOptions(status?: GrievanceStatus) {
  return cursorPaged(complianceKeys.grievanceList(status), (cursor, signal) =>
    apiRequest(withQuery('/grievances', { status, cursor }), GrievancePageSchema, { signal }),
  );
}

export function grievanceQueryOptions(grievanceId: string) {
  return queryOptions({
    queryKey: complianceKeys.grievance(grievanceId),
    queryFn: ({ signal }) =>
      apiRequest(`/grievances/${segment(grievanceId)}`, GrievanceSchema, { signal }),
  });
}

/** The steps taken on a grievance, oldest first. Append-only. */
export function grievanceStepsQueryOptions(grievanceId: string) {
  return cursorPaged(complianceKeys.grievanceSteps(grievanceId), (cursor, signal) =>
    apiRequest(
      withQuery(`/grievances/${segment(grievanceId)}/steps`, { cursor }),
      GrievanceStepPageSchema,
      { signal },
    ),
  );
}

/**
 * Students whose name matches, for naming a complainant. The text is personal
 * data, so it travels in a POST body and never the address.
 */
export function complainantSearchQueryOptions(text: string) {
  return queryOptions({
    queryKey: complianceKeys.studentSearch(text),
    queryFn: ({ signal }) =>
      apiRequest('/students/search', StudentPageSchema, {
        method: 'POST',
        body: { text, limit: STUDENT_SEARCH_SIZE },
        signal,
      }),
  });
}

/** Saved reports, newest first. */
export const reportListQueryOptions = cursorPaged(complianceKeys.reportList(), (cursor, signal) =>
  apiRequest(withQuery('/compliance/reports', { cursor }), ReportPageSchema, { signal }),
);

export function reportQueryOptions(reportId: string) {
  return queryOptions({
    queryKey: complianceKeys.report(reportId),
    queryFn: ({ signal }) =>
      apiRequest(`/compliance/reports/${segment(reportId)}`, ComplianceReportSchema, { signal }),
  });
}

/** What a report for the period would hold. Nothing is saved. */
export function reportPreviewQueryOptions(period: ReportPeriod) {
  return queryOptions({
    queryKey: complianceKeys.preview(period),
    queryFn: ({ signal }) =>
      apiRequest(withQuery('/compliance/reports/preview', { ...period }), ReportPreviewSchema, {
        signal,
      }),
  });
}

/** The organisation's audit log, newest first. Filters are IDs, codes and dates only. */
export function auditEventsQueryOptions(filter: AuditFilter) {
  return cursorPaged(complianceKeys.audit(filter), (cursor, signal) =>
    apiRequest(withQuery('/audit-events', { ...filter, cursor }), AuditEventPageSchema, {
      signal,
    }),
  );
}
