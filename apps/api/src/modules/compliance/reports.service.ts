import {
  MAX_EXPORT_ROWS,
  ReportContentSchema,
  utcDateOf,
  type PageQuery,
  type ReportContent,
} from '@aos/shared';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef } from '../members';
import { assertIdCursor } from '../students';
import { assertNotFuture, pageFrom, type ComplianceWork } from './compliance-work';
import { formatMinorAmount, toCsv, type CsvCell } from './csv';

/**
 * Quarterly and annual reports (`np.quarterly-report`, `np.annual-report`;
 * `docs/country-packs/np-nepal.md`, `np-quarterly`). The owner picks AD start
 * and end dates. Students sent abroad are visas granted in the period, with
 * the institution and course from the application; fees paid to foreign
 * institutions are remittances paid in the period; income from foreign
 * institutions is typed by the owner. A saved report is a frozen snapshot.
 *
 * The layout follows the pack's draft template. It is not the ministry's
 * form, which has not been obtained.
 */

/** A section longer than this is refused: ask for a shorter period. */
export const MAX_REPORT_SECTION_ROWS = 5_000;

export interface ReportPeriod {
  kind: 'quarterly' | 'annual';
  periodStart: string;
  periodEnd: string;
}

export interface IncomeLine {
  currency: string;
  receivedMinor: number;
  outstandingMinor: number;
}

function tooLarge(): AppError {
  return new AppError(
    'conflict',
    'The period holds too many records for one report. Choose a shorter period',
    {
      issues: [{ path: 'period', message: 'report_too_large' }],
    },
  );
}

async function namesOfProviders(work: ComplianceWork, providerIds: readonly string[]) {
  const unique = [...new Set(providerIds)];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await work.db.provider.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((row) => [row.id, row.name]));
}

async function applicationsByIds(work: ComplianceWork, applicationIds: readonly string[]) {
  const unique = [...new Set(applicationIds)];
  if (unique.length === 0) return new Map<string, { courseName: string; providerId: string }>();
  const rows = await work.db.application.findMany({
    where: { id: { in: unique } },
    select: { id: true, courseName: true, providerId: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

async function studentsSentAbroad(work: ComplianceWork, period: ReportPeriod) {
  const cases = await work.db.visaCase.findMany({
    where: { stage: 'granted', grantedOn: { gte: period.periodStart, lte: period.periodEnd } },
    orderBy: { grantedOn: 'asc' },
    take: MAX_REPORT_SECTION_ROWS + 1,
    select: { applicationId: true, studentId: true, destinationCountry: true, grantedOn: true },
  });
  if (cases.length > MAX_REPORT_SECTION_ROWS) throw tooLarge();
  const applications = await applicationsByIds(
    work,
    cases.map((row) => row.applicationId),
  );
  const studentIds = [...new Set(cases.map((row) => row.studentId))];
  const [providers, students] = await Promise.all([
    namesOfProviders(
      work,
      [...applications.values()].map((application) => application.providerId),
    ),
    studentIds.length === 0
      ? []
      : work.db.student.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, fullName: true, levelSought: true },
        }),
  ]);
  const studentOf = new Map(students.map((student) => [student.id, student]));
  return cases.map((row) => {
    const application = applications.get(row.applicationId);
    const student = studentOf.get(row.studentId);
    return {
      studentName: student?.fullName ?? '',
      destinationCountry: row.destinationCountry,
      institution: application ? (providers.get(application.providerId) ?? '') : '',
      level: student?.levelSought ?? null,
      course: application?.courseName ?? '',
      grantedOn: row.grantedOn ?? '',
    };
  });
}

async function remittancesPaid(work: ComplianceWork, period: ReportPeriod) {
  const rows = await work.db.remittance.findMany({
    where: { paidOn: { gte: period.periodStart, lte: period.periodEnd } },
    orderBy: [{ paidOn: 'asc' }, { id: 'asc' }],
    take: MAX_REPORT_SECTION_ROWS + 1,
    select: { applicationId: true, paidOn: true, amountMinor: true, currency: true, bank: true },
  });
  if (rows.length > MAX_REPORT_SECTION_ROWS) throw tooLarge();
  const applications = await applicationsByIds(
    work,
    rows.map((row) => row.applicationId),
  );
  const providers = await namesOfProviders(
    work,
    [...applications.values()].map((application) => application.providerId),
  );
  return rows.map((row) => {
    const application = applications.get(row.applicationId);
    return {
      paidOn: row.paidOn,
      amountMinor: row.amountMinor,
      currency: row.currency,
      bank: row.bank,
      institution: application ? (providers.get(application.providerId) ?? '') : '',
    };
  });
}

/** Sums by currency. Amounts in different currencies are never added together. */
function totalsByCurrency(rows: readonly { currency: string; amountMinor: number }[]) {
  const totals = new Map<string, number>();
  for (const row of rows)
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amountMinor);
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amountMinor]) => ({ currency, amountMinor }));
}

/**
 * What a report for the period holds, read now.
 *
 * @throws AppError conflict (`report_too_large`) for a section beyond MAX_REPORT_SECTION_ROWS
 */
export async function buildReportContent(
  work: ComplianceWork,
  period: ReportPeriod,
  income: readonly IncomeLine[],
): Promise<ReportContent> {
  const [studentsSent, remittances] = await Promise.all([
    studentsSentAbroad(work, period),
    remittancesPaid(work, period),
  ]);
  return {
    studentsSent,
    remittances,
    remittanceTotals: totalsByCurrency(remittances),
    income: income.map((line) => ({ ...line })),
  };
}

/** The report for a period as it would be saved now, without income. Nothing is stored. */
export async function previewReport(work: ComplianceWork, period: ReportPeriod) {
  return { ...period, content: await buildReportContent(work, period, []) };
}

/**
 * Saves a report for the period as a frozen snapshot, with the income the
 * owner typed.
 *
 * @throws AppError conflict (`report_too_large`)
 */
export async function createReport(
  work: ComplianceWork,
  body: ReportPeriod & { income: IncomeLine[] },
): Promise<{ reportId: string }> {
  const content = await buildReportContent(work, body, body.income);
  const report = await work.db.complianceReport.create({
    data: {
      orgId: work.actor.orgId,
      kind: body.kind,
      periodStart: body.periodStart,
      periodEnd: body.periodEnd,
      snapshot: content,
      studentsSentCount: content.studentsSent.length,
      remittanceCount: content.remittances.length,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { reportId: report.id };
}

const REPORT_LIST_FIELDS = {
  id: true,
  kind: true,
  periodStart: true,
  periodEnd: true,
  studentsSentCount: true,
  remittanceCount: true,
  submittedOn: true,
  createdByMemberId: true,
  createdAt: true,
} as const;

/** Saved reports, newest first. */
export async function listReports(work: ComplianceWork, page: PageQuery) {
  assertIdCursor(page.cursor);
  const rows = await work.db.complianceReport.findMany({
    where: page.cursor ? { id: { lt: page.cursor } } : {},
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: REPORT_LIST_FIELDS,
  });
  const names = await loadMemberNames(
    work.db,
    rows.map((row) => row.createdByMemberId),
  );
  return pageFrom(rows, page.limit, ({ createdByMemberId, ...row }) => ({
    ...row,
    createdBy: memberRef(names, createdByMemberId),
    createdAt: row.createdAt.toISOString(),
  }));
}

async function loadReport(work: ComplianceWork, reportId: string) {
  const row = await work.db.complianceReport.findUnique({
    where: { id: reportId },
    select: {
      ...REPORT_LIST_FIELDS,
      snapshot: true,
      submissionReference: true,
      submittedByMemberId: true,
    },
  });
  if (!row) throw notFound('Report', { reportId });
  // The snapshot was written by this code; parsing guards against a changed shape.
  const content = ReportContentSchema.parse(row.snapshot);
  return { ...row, content };
}

/**
 * One saved report with its snapshot.
 *
 * @throws AppError not_found
 */
export async function readReport(work: ComplianceWork, reportId: string) {
  const row = await loadReport(work, reportId);
  const names = await loadMemberNames(work.db, [row.createdByMemberId, row.submittedByMemberId]);
  return {
    id: row.id,
    kind: row.kind,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    studentsSentCount: row.studentsSentCount,
    remittanceCount: row.remittanceCount,
    submittedOn: row.submittedOn,
    createdBy: memberRef(names, row.createdByMemberId),
    createdAt: row.createdAt.toISOString(),
    content: row.content,
    submissionReference: row.submissionReference,
    submittedBy: memberRef(names, row.submittedByMemberId),
  };
}

/**
 * Records when and with which reference the report was submitted. Once.
 *
 * @throws AppError not_found; conflict when already recorded; invalid_input for a future date
 */
export async function markReportSubmitted(
  work: ComplianceWork,
  reportId: string,
  body: { submittedOn: string; submissionReference: string },
): Promise<{ reportId: string }> {
  assertNotFuture(body.submittedOn, utcDateOf(work.now), 'body.submittedOn');
  const report = await work.db.complianceReport.findUnique({
    where: { id: reportId },
    select: { id: true },
  });
  if (!report) throw notFound('Report', { reportId });
  const updated = await work.db.complianceReport.updateMany({
    where: { id: report.id, OR: [{ submittedOn: { isSet: false } }, { submittedOn: null }] },
    data: { ...body, submittedByMemberId: work.memberId },
  });
  if (updated.count !== 1) {
    throw new AppError('conflict', 'This report is already recorded as submitted', {
      logContext: { reportId },
    });
  }
  return { reportId: report.id };
}

export interface CsvFile {
  fileName: string;
  csv: string;
  rowCount: number;
  truncated: boolean;
}

/**
 * A saved report as CSV: the period, then one block per section.
 *
 * @throws AppError not_found
 */
export async function exportReport(
  work: ComplianceWork,
  reportId: string,
): Promise<CsvFile & { reportId: string }> {
  const report = await loadReport(work, reportId);
  const { content } = report;
  const rows: CsvCell[][] = [
    ['Report', report.kind, 'Period start', report.periodStart, 'Period end', report.periodEnd],
    ['Submitted on', report.submittedOn, 'Reference', report.submissionReference],
    [],
    ['Students sent abroad (visa granted in the period)'],
    ['Student', 'Destination', 'Institution', 'Level', 'Course', 'Visa granted on'],
    ...content.studentsSent.map((row) => [
      row.studentName,
      row.destinationCountry,
      row.institution,
      row.level,
      row.course,
      row.grantedOn,
    ]),
    [],
    ['Fees paid to foreign institutions'],
    ['Paid on', 'Institution', 'Bank', 'Currency', 'Amount'],
    ...content.remittances.map((row) => [
      row.paidOn,
      row.institution,
      row.bank,
      row.currency,
      formatMinorAmount(row.amountMinor, row.currency),
    ]),
    ...content.remittanceTotals.map((row) => [
      'Total',
      null,
      null,
      row.currency,
      formatMinorAmount(row.amountMinor, row.currency),
    ]),
    [],
    ['Income from foreign institutions (entered by the owner)'],
    ['Currency', 'Received', 'Outstanding'],
    ...content.income.map((row) => [
      row.currency,
      formatMinorAmount(row.receivedMinor, row.currency),
      formatMinorAmount(row.outstandingMinor, row.currency),
    ]),
  ];
  return {
    reportId: report.id,
    fileName: `${report.kind}-report-${report.periodStart}-${report.periodEnd}.csv`,
    csv: toCsv(rows),
    rowCount: content.studentsSent.length + content.remittances.length + content.income.length,
    truncated: false,
  };
}

const MS_PER_DAY = 86_400_000;

function dayStart(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

async function studentNames(work: ComplianceWork, studentIds: readonly string[]) {
  const unique = [...new Set(studentIds)];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await work.db.student.findMany({
    where: { id: { in: unique } },
    select: { id: true, fullName: true },
  });
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

/**
 * The fee ledger for a period, for the auditor: invoices issued, receipts,
 * refunds paid and remittances paid in it, void ones included and marked.
 * At most MAX_EXPORT_ROWS rows; a larger period says so.
 */
export async function exportFeeLedger(
  work: ComplianceWork,
  period: { periodStart: string; periodEnd: string },
): Promise<CsvFile> {
  const take = MAX_EXPORT_ROWS + 1;
  const inPeriod = { gte: period.periodStart, lte: period.periodEnd };
  const [invoices, receipts, refunds, remittances] = await Promise.all([
    work.db.invoice.findMany({
      where: {
        issuedAt: {
          gte: dayStart(period.periodStart),
          lt: new Date(dayStart(period.periodEnd).getTime() + MS_PER_DAY),
        },
      },
      orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
      take,
      select: {
        number: true,
        issuedAt: true,
        studentId: true,
        subtotalMinor: true,
        vatMinor: true,
        totalMinor: true,
        currency: true,
        paymentStatus: true,
      },
    }),
    work.db.receipt.findMany({
      where: { paidOn: inPeriod },
      orderBy: [{ paidOn: 'asc' }, { id: 'asc' }],
      take,
      select: {
        number: true,
        paidOn: true,
        studentId: true,
        amountMinor: true,
        currency: true,
        state: true,
        channel: true,
        bankReference: true,
        invoiceNumber: true,
      },
    }),
    work.db.refund.findMany({
      where: { paidOn: inPeriod },
      orderBy: [{ paidOn: 'asc' }, { id: 'asc' }],
      take,
      select: {
        id: true,
        paidOn: true,
        studentId: true,
        amountMinor: true,
        currency: true,
        status: true,
        channel: true,
        reference: true,
        invoiceNumber: true,
      },
    }),
    work.db.remittance.findMany({
      where: { paidOn: inPeriod },
      orderBy: [{ paidOn: 'asc' }, { id: 'asc' }],
      take,
      select: {
        id: true,
        paidOn: true,
        studentId: true,
        amountMinor: true,
        currency: true,
        bank: true,
        reference: true,
      },
    }),
  ]);
  const names = await studentNames(work, [
    ...invoices.map((row) => row.studentId),
    ...receipts.map((row) => row.studentId),
    ...refunds.map((row) => row.studentId),
    ...remittances.map((row) => row.studentId),
  ]);
  const name = (studentId: string) => names.get(studentId) ?? '';
  const ledger: CsvCell[][] = [
    ...invoices.map((row) => [
      'invoice',
      row.number,
      utcDateOf(row.issuedAt),
      name(row.studentId),
      row.currency,
      formatMinorAmount(row.totalMinor, row.currency),
      formatMinorAmount(row.vatMinor, row.currency),
      row.paymentStatus,
      null,
      null,
      null,
    ]),
    ...receipts.map((row) => [
      'receipt',
      row.number,
      row.paidOn,
      name(row.studentId),
      row.currency,
      formatMinorAmount(row.amountMinor, row.currency),
      null,
      row.state,
      row.channel,
      row.bankReference,
      row.invoiceNumber,
    ]),
    ...refunds.map((row) => [
      'refund',
      row.id,
      row.paidOn,
      name(row.studentId),
      row.currency,
      formatMinorAmount(row.amountMinor, row.currency),
      null,
      row.status,
      row.channel,
      row.reference,
      row.invoiceNumber,
    ]),
    ...remittances.map((row) => [
      'remittance',
      row.id,
      row.paidOn,
      name(row.studentId),
      row.currency,
      formatMinorAmount(row.amountMinor, row.currency),
      null,
      null,
      row.bank,
      row.reference,
      null,
    ]),
  ];
  const kept = ledger.slice(0, MAX_EXPORT_ROWS);
  const header: CsvCell[] = [
    'Type',
    'Number or ID',
    'Date',
    'Student',
    'Currency',
    'Amount',
    'VAT',
    'Status',
    'Channel or bank',
    'Reference',
    'Invoice',
  ];
  return {
    fileName: `fee-ledger-${period.periodStart}-${period.periodEnd}.csv`,
    csv: toCsv([header, ...kept]),
    rowCount: kept.length,
    truncated: ledger.length > MAX_EXPORT_ROWS,
  };
}
