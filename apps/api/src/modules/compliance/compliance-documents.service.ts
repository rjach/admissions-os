import {
  can,
  COMPLIANCE_DOCUMENT_PURPOSES,
  type Action,
  type ComplianceDocumentPurpose,
  type ComplianceDocumentSubject,
  type PageQuery,
  type UploadRejectionReason,
} from '@aos/shared';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import {
  defineJob,
  enqueueJob,
  JobError,
  latestJobOn,
  type JobContext,
  type JobPayload,
  type JobStatus,
} from '../../platform/jobs';
import { checkUpload, type UploadCheckDependencies } from '../../platform/storage/check-upload';
import {
  assertKeyInFolder,
  type DocumentStorage,
  type StoredFileKind,
} from '../../platform/storage/storage';
import { CHECK_FAILURES, DOWNLOAD_LINK_SECONDS, failUnfinishedCheck } from '../documents';
import { loadMemberNames, memberRef } from '../members';
import { assertIdCursor } from '../students';
import {
  branchIdScope,
  changedMeanwhile,
  loadScopedBranch,
  pageFrom,
  type ComplianceWork,
} from './compliance-work';
import { loadScopedQualification } from './staff.service';

/**
 * Files behind compliance records: a licence, a deposit receipt or bank
 * letter, premises photos and staff certificates. They go through the same
 * pipeline as student documents (signed ticket into the organisation's
 * quarantine, `checkUpload` in a background job, release to documents, links
 * of at most 300 seconds) but are never attached to a student: `studentId` is
 * unset and the purpose is a compliance one, so no student document query
 * (which filters on student and on `checklist` or `agreement`) can return one.
 *
 * Access follows the record, not `document.download`: the licence, deposit and
 * premises need `compliance.read` to see and `licence.manage` to upload, a
 * qualification `staff_register.read` and `staff_register.manage`. Records of
 * another office are "not found" for a branch manager.
 */

/** The upload check of one compliance file. Payload: the document ID only. */
export const COMPLIANCE_DOCUMENT_CHECK_JOB = defineJob({
  kind: 'compliance.document_check',
  payloadIds: ['documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  // As `document.check`: about five minutes of retries for a scanner that is restarting.
  maxAttempts: 6,
});

type Access = 'read' | 'manage';

const ACTION_BY_PURPOSE: Record<ComplianceDocumentPurpose, Record<Access, Action>> = {
  licence: { read: 'compliance.read', manage: 'licence.manage' },
  deposit: { read: 'compliance.read', manage: 'licence.manage' },
  premises: { read: 'compliance.read', manage: 'licence.manage' },
  staff_qualification: { read: 'staff_register.read', manage: 'staff_register.manage' },
};

/** The document field that links a file to its subject, by purpose. */
const SUBJECT_FIELD = {
  licence: 'branchLicenceId',
  deposit: 'branchDepositId',
  premises: 'complianceBranchId',
  staff_qualification: 'staffQualificationId',
} as const satisfies Record<ComplianceDocumentPurpose, string>;

type SubjectLink = Partial<Record<(typeof SUBJECT_FIELD)[ComplianceDocumentPurpose], string>>;

const COMPLIANCE_PURPOSE_FILTER = { in: [...COMPLIANCE_DOCUMENT_PURPOSES] };

function isCompliancePurpose(purpose: string): purpose is ComplianceDocumentPurpose {
  return (COMPLIANCE_DOCUMENT_PURPOSES as readonly string[]).includes(purpose);
}

function assertMay(work: ComplianceWork, purpose: ComplianceDocumentPurpose, access: Access) {
  if (!can(work.actor.role, ACTION_BY_PURPOSE[purpose][access])) {
    throw new AppError('forbidden', 'You do not have permission to do this');
  }
}

/**
 * Loads the record a file belongs to, in the person's scope, and returns the
 * fields that link a document to it.
 *
 * @throws AppError forbidden without the record's permission; not_found outside scope
 */
async function resolveSubject(
  work: ComplianceWork,
  subject: ComplianceDocumentSubject,
  access: Access,
): Promise<SubjectLink> {
  assertMay(work, subject.purpose, access);
  const branchId = branchIdScope(work.actor);
  switch (subject.purpose) {
    case 'licence': {
      const licence = await work.db.branchLicence.findFirst({
        where: { id: subject.subjectId, ...(branchId ? { branchId } : {}) },
        select: { id: true, branchId: true },
      });
      if (!licence) throw notFound('Licence', { licenceId: subject.subjectId });
      return { branchLicenceId: licence.id, complianceBranchId: licence.branchId };
    }
    case 'deposit': {
      const deposit = await work.db.branchDeposit.findFirst({
        where: { id: subject.subjectId, ...(branchId ? { branchId } : {}) },
        select: { id: true, branchId: true },
      });
      if (!deposit) throw notFound('Deposit', { depositId: subject.subjectId });
      return { branchDepositId: deposit.id, complianceBranchId: deposit.branchId };
    }
    case 'premises': {
      const branch = await loadScopedBranch(work, subject.subjectId);
      return { complianceBranchId: branch.id };
    }
    case 'staff_qualification': {
      const qualification = await loadScopedQualification(work, subject.subjectId);
      return { staffQualificationId: qualification.id };
    }
  }
}

const DOCUMENT_FIELDS = {
  id: true,
  purpose: true,
  status: true,
  storageKey: true,
  storedKind: true,
  format: true,
  pages: true,
  bytes: true,
  sha256: true,
  rejectionReason: true,
  uploadedByMemberId: true,
  uploadReceivedAt: true,
  complianceBranchId: true,
  branchLicenceId: true,
  branchDepositId: true,
  staffQualificationId: true,
  createdAt: true,
} as const;

interface ComplianceDocumentRow {
  id: string;
  purpose: ComplianceDocumentPurpose;
  status: 'pending_check' | 'rejected' | 'current' | 'superseded';
  storageKey: string;
  storedKind: StoredFileKind | null;
  format: string | null;
  pages: number | null;
  bytes: number | null;
  sha256: string | null;
  rejectionReason: UploadRejectionReason | null;
  uploadedByMemberId: string | null;
  uploadReceivedAt: Date | null;
  complianceBranchId: string | null;
  branchLicenceId: string | null;
  branchDepositId: string | null;
  staffQualificationId: string | null;
  createdAt: Date;
}

function subjectIdOf(row: ComplianceDocumentRow): string {
  return row[SUBJECT_FIELD[row.purpose]] ?? '';
}

/**
 * Loads a compliance file and checks the person may reach its record. A
 * student document, or one in another organisation, is "not found".
 *
 * @throws AppError not_found; forbidden without the record's permission
 */
async function loadComplianceDocument(
  work: ComplianceWork,
  documentId: string,
  access: Access,
): Promise<ComplianceDocumentRow> {
  const row = await work.db.document.findFirst({
    where: { id: documentId, purpose: COMPLIANCE_PURPOSE_FILTER },
    select: DOCUMENT_FIELDS,
  });
  if (!row || !isCompliancePurpose(row.purpose)) throw notFound('Document', { documentId });
  const document: ComplianceDocumentRow = { ...row, purpose: row.purpose };
  await resolveSubject(
    work,
    { purpose: document.purpose, subjectId: subjectIdOf(document) },
    access,
  );
  return document;
}

/**
 * Issues a ticket to upload a file for a compliance record. The file lands in
 * the organisation's quarantine and is unusable until its check passes.
 *
 * @throws AppError forbidden; not_found; storage_not_configured without storage
 */
export async function issueComplianceUploadTicket(
  work: ComplianceWork,
  storage: DocumentStorage,
  subject: ComplianceDocumentSubject,
): Promise<{ documentId: string; uploadUrl: string; fields: Record<string, string> }> {
  const link = await resolveSubject(work, subject, 'manage');
  const orgId = work.actor.orgId;
  const ticket = storage.createUploadTicket(orgId);
  assertKeyInFolder(ticket.storageKey, orgId, 'quarantine');
  const document = await work.db.document.create({
    data: {
      orgId,
      purpose: subject.purpose,
      ...link,
      storageKey: ticket.storageKey,
      ticketIssuedAt: work.now,
      uploaderKind: 'member',
      uploadedByMemberId: work.memberId,
      uploadedByStudentId: null,
    },
    select: { id: true },
  });
  return { documentId: document.id, uploadUrl: ticket.uploadUrl, fields: ticket.fields };
}

const PENDING_JOB_STATUSES: readonly JobStatus[] = ['queued', 'running'];

type CheckOutcome = 'clean' | 'rejected' | 'pending' | 'failed';

function completion(
  documentId: string,
  outcome: CheckOutcome,
  rejectionReason: UploadRejectionReason | null = null,
) {
  return { documentId, outcome, rejectionReason };
}

/**
 * Records that the browser has sent the file and queues its check. Asked
 * again while a check is pending, it queues nothing; after a check gave up,
 * it queues a new one.
 *
 * @throws AppError not_found; forbidden; conflict when already checked
 */
export async function receiveComplianceUpload(work: ComplianceWork, documentId: string) {
  const document = await loadComplianceDocument(work, documentId, 'manage');
  if (document.status !== 'pending_check') {
    throw new AppError('conflict', 'This upload has already been checked', {
      logContext: { documentId: document.id },
    });
  }
  const latest = await latestJobOn(work.db, COMPLIANCE_DOCUMENT_CHECK_JOB, document.id);
  if (latest && PENDING_JOB_STATUSES.includes(latest.status)) {
    return completion(document.id, 'pending');
  }
  if (document.uploadReceivedAt === null) {
    await work.db.document.update({
      where: { id: document.id },
      data: { uploadReceivedAt: work.now },
      select: { id: true },
    });
  }
  await enqueueJob(
    work.db,
    { orgId: work.actor.orgId, userId: work.actor.userId, requestId: work.requestId },
    COMPLIANCE_DOCUMENT_CHECK_JOB,
    { documentId: document.id },
    work.now,
  );
  return completion(document.id, 'pending');
}

/**
 * Where a compliance file's check stands, for the screen to poll.
 *
 * @throws AppError not_found; forbidden
 */
export async function readComplianceUploadCheck(work: ComplianceWork, documentId: string) {
  const document = await loadComplianceDocument(work, documentId, 'read');
  switch (document.status) {
    case 'current':
    case 'superseded':
      return completion(document.id, 'clean');
    case 'rejected':
      return completion(document.id, 'rejected', document.rejectionReason);
    case 'pending_check': {
      const latest = await latestJobOn(work.db, COMPLIANCE_DOCUMENT_CHECK_JOB, document.id);
      return completion(document.id, latest?.status === 'failed' ? 'failed' : 'pending');
    }
  }
}

/**
 * A link of at most 300 seconds to one released compliance file, created only
 * after the tenant client returned the record. The route audits it.
 *
 * @throws AppError not_found for a file not released; forbidden
 */
export async function createComplianceDownloadLink(
  work: ComplianceWork,
  storage: DocumentStorage,
  documentId: string,
): Promise<{ documentId: string; url: string; expiresInSeconds: number }> {
  const document = await loadComplianceDocument(work, documentId, 'read');
  if (document.status !== 'current' || document.storedKind === null) {
    throw notFound('Document', { documentId });
  }
  const url = storage.createDownloadUrl({
    orgId: work.actor.orgId,
    storageKey: document.storageKey,
    kind: document.storedKind,
    ttlSeconds: DOWNLOAD_LINK_SECONDS,
  });
  return { documentId: document.id, url, expiresInSeconds: DOWNLOAD_LINK_SECONDS };
}

/**
 * Every file of one compliance record, newest first, whatever its check says.
 *
 * @throws AppError forbidden; not_found; invalid_input for a bad cursor
 */
export async function listComplianceDocuments(
  work: ComplianceWork,
  query: ComplianceDocumentSubject & PageQuery,
) {
  assertIdCursor(query.cursor);
  const link = await resolveSubject(work, query, 'read');
  const field = SUBJECT_FIELD[query.purpose];
  const rows = await work.db.document.findMany({
    where: {
      purpose: query.purpose,
      [field]: link[field],
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: DOCUMENT_FIELDS,
  });
  const documents = rows.flatMap((row) =>
    isCompliancePurpose(row.purpose) ? [{ ...row, purpose: row.purpose }] : [],
  );
  const names = await loadMemberNames(
    work.db,
    documents.map((row) => row.uploadedByMemberId),
  );
  return pageFrom(documents, query.limit, (row) => ({
    id: row.id,
    purpose: row.purpose,
    subjectId: subjectIdOf(row),
    status: row.status,
    format: row.format,
    pages: row.pages,
    bytes: row.bytes,
    sha256: row.sha256,
    uploadedBy: memberRef(names, row.uploadedByMemberId),
    createdAt: row.createdAt.toISOString(),
  }));
}

// ---------- The check job ----------

type CheckContext = JobContext<JobPayload<'documentId'>>;

export interface ComplianceCheckDependencies extends UploadCheckDependencies {
  storage: DocumentStorage;
}

const documentResource = (documentId: string) => ({
  resourceType: 'document',
  resourceId: documentId,
});

async function finishCheck(
  context: CheckContext,
  documentId: string,
  write: (transaction: TenantTransaction, now: Date) => Promise<{ count: number }>,
  action: string,
): Promise<void> {
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    const updated = await write(transaction, context.now());
    if (updated.count !== 1) throw changedMeanwhile('upload', documentId);
    await recordAudit(
      transaction,
      systemAuditActor(context.job.orgId, context.enqueuedByUserId),
      context.requestId,
      { action, ...documentResource(documentId) },
    );
    await context.completeIn(transaction);
  });
}

/**
 * Checks one compliance file and records the outcome: rejected with its
 * reason, or released as the record's current file. Recording the release is
 * one short transaction; a release the store made but the record missed is
 * reported for a person (`released_unrecorded`), never retried.
 *
 * @throws JobError `document_not_found`, `check_unfinished` (retried), `released_unrecorded`
 */
export async function runComplianceDocumentCheck(
  context: CheckContext,
  deps: ComplianceCheckDependencies,
): Promise<void> {
  const orgId = context.job.orgId;
  const { documentId } = context.payload;
  const document = await context.db.document.findFirst({
    where: { id: documentId, purpose: COMPLIANCE_PURPOSE_FILTER },
    select: { id: true, status: true, storageKey: true },
  });
  if (!document) throw new JobError(CHECK_FAILURES.documentMissing, false);
  if (document.status !== 'pending_check') return;
  const outcome = await checkUpload({ orgId, storageKey: document.storageKey }, deps);
  if (outcome.status === 'rejected') {
    if (outcome.reason === 'unreadable') {
      return failUnfinishedCheck({ orgId, storageKey: document.storageKey }, deps.storage);
    }
    const reason = outcome.reason;
    await finishCheck(
      context,
      document.id,
      (transaction, now) =>
        transaction.document.updateMany({
          where: { id: document.id, status: 'pending_check' },
          data: { status: 'rejected', rejectionReason: reason, checkedAt: now },
        }),
      'document.check_reject',
    );
    return;
  }
  await finishCheck(
    context,
    document.id,
    (transaction, now) =>
      transaction.document.updateMany({
        where: { id: document.id, status: 'pending_check', storageKey: document.storageKey },
        data: {
          status: 'current',
          storageKey: outcome.storageKey,
          storedKind: outcome.kind,
          bytes: outcome.bytes,
          format: outcome.format,
          pages: outcome.pages ?? null,
          sha256: outcome.sha256,
          checkedAt: now,
        },
      }),
    'document.release',
  );
}
