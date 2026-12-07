import {
  canMoveAgreement,
  canMoveChecklistItem,
  type DocumentVersion,
  type UploadCompletion,
  type UploaderKind,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob, latestJobOn, type JobStatus } from '../../platform/jobs';
import type { UploadCheckDependencies } from '../../platform/storage/check-upload';
import { assertKeyInFolder, type DocumentStorage } from '../../platform/storage/storage';
import { assertIdCursor } from '../students';
import { loadMemberNames } from '../members';
import { loadItem } from './checklist.service';
import {
  DOCUMENT_VERSION_FIELDS,
  documentMemberIds,
  isStudentDocumentPurpose,
  STUDENT_DOCUMENT_PURPOSES,
  toDocumentVersion,
  type DocumentVersionRow,
} from './document-views';
import { DOCUMENT_CHECK_JOB } from './document-job-kinds';
import { type FileWork } from './file-work';

/**
 * Uploads: a signed ticket sends the file from the browser straight to the
 * organisation's quarantine; completion queues the upload check, which runs as
 * a background job (upload-check.service.ts) and releases a clean file to the
 * documents folder. Fails closed: a file the check could not finish stays in
 * quarantine, and nothing can use it.
 *
 * The functions take the uploader rather than a colleague, so the student
 * portal (Release 1, area 8) calls the same code with the student as uploader.
 * The caller has already checked that the uploader may reach the student.
 */

/** How long a download link works. The store's maximum is 300 seconds. */
export const DOWNLOAD_LINK_SECONDS = 120;

export type Uploader =
  { kind: 'member'; memberId: string } | { kind: 'student'; studentId: string };

export interface UploadDependencies extends UploadCheckDependencies {
  storage: DocumentStorage;
}

function uploaderFields(uploader: Uploader): {
  uploaderKind: UploaderKind;
  uploadedByMemberId: string | null;
  uploadedByStudentId: string | null;
} {
  return uploader.kind === 'member'
    ? { uploaderKind: 'member', uploadedByMemberId: uploader.memberId, uploadedByStudentId: null }
    : {
        uploaderKind: 'student',
        uploadedByMemberId: null,
        uploadedByStudentId: uploader.studentId,
      };
}

type DocumentTarget =
  { purpose: 'checklist'; checklistItemId: string } | { purpose: 'agreement'; agreementId: string };

async function issueTicket(
  work: FileWork,
  storage: DocumentStorage,
  request: { studentId: string; uploader: Uploader; target: DocumentTarget },
): Promise<{ documentId: string; uploadUrl: string; fields: Record<string, string> }> {
  const orgId = work.auditActor.orgId;
  // Signed before the record is written: with no storage there is nothing to record.
  const ticket = storage.createUploadTicket(orgId);
  assertKeyInFolder(ticket.storageKey, orgId, 'quarantine');
  const { target } = request;
  const document = await work.db.document.create({
    data: {
      orgId,
      studentId: request.studentId,
      purpose: target.purpose,
      checklistItemId: target.purpose === 'checklist' ? target.checklistItemId : null,
      serviceAgreementId: target.purpose === 'agreement' ? target.agreementId : null,
      storageKey: ticket.storageKey,
      ticketIssuedAt: work.now,
      ...uploaderFields(request.uploader),
    },
    select: { id: true },
  });
  return { documentId: document.id, uploadUrl: ticket.uploadUrl, fields: ticket.fields };
}

/**
 * Issues a ticket to upload a new version for a checklist item. A new
 * version supersedes the current one when it passes its check; nothing is
 * overwritten. An item marked not applicable takes no uploads.
 *
 * @throws AppError not_found for an item not the student's; conflict for an item that takes no upload;
 *   storage_not_configured without storage
 */
export async function issueChecklistUploadTicket(
  work: FileWork,
  storage: DocumentStorage,
  request: { studentId: string; itemId: string; uploader: Uploader },
): Promise<{ documentId: string; uploadUrl: string; fields: Record<string, string> }> {
  const item = await loadItem(work.db, request.studentId, request.itemId);
  if (!item.inCurrentChecklist || !canMoveChecklistItem(item.status, 'uploaded')) {
    throw new AppError('conflict', 'This document does not take an upload now', {
      logContext: { itemId: item.id, status: item.status },
    });
  }
  return issueTicket(work, storage, {
    studentId: request.studentId,
    uploader: request.uploader,
    target: { purpose: 'checklist', checklistItemId: item.id },
  });
}

/**
 * Issues a ticket to upload the signed copy of an agreement that is not yet
 * signed or void.
 *
 * @throws AppError not_found for an agreement not the student's; conflict when it cannot be signed
 */
export async function issueAgreementUploadTicket(
  work: FileWork,
  storage: DocumentStorage,
  request: { studentId: string; agreementId: string; uploader: Uploader },
): Promise<{ documentId: string; uploadUrl: string; fields: Record<string, string> }> {
  const agreement = await work.db.serviceAgreement.findFirst({
    where: { id: request.agreementId, studentId: request.studentId },
    select: { id: true, status: true },
  });
  if (!agreement) throw notFound('Agreement', { agreementId: request.agreementId });
  if (!canMoveAgreement(agreement.status, 'signed')) {
    throw new AppError('conflict', 'This agreement can no longer be signed', {
      logContext: { agreementId: agreement.id, status: agreement.status },
    });
  }
  return issueTicket(work, storage, {
    studentId: request.studentId,
    uploader: request.uploader,
    target: { purpose: 'agreement', agreementId: agreement.id },
  });
}

interface ReceivedDocument {
  id: string;
  purpose: 'checklist' | 'agreement';
  status: DocumentVersion['status'];
  checklistItemId: string | null;
  serviceAgreementId: string | null;
  uploadReceivedAt: Date | null;
}

/** Refuses an upload whose item or agreement no longer takes a file, before anything is queued. */
async function assertTargetAcceptsFile(db: TenantTransaction, document: ReceivedDocument) {
  if (document.purpose === 'checklist') {
    const item = await db.checklistItem.findUniqueOrThrow({
      where: { id: document.checklistItemId ?? '' },
      select: { id: true, status: true },
    });
    if (!canMoveChecklistItem(item.status, 'uploaded')) {
      throw new AppError('conflict', 'This document does not take an upload now', {
        logContext: { itemId: item.id },
      });
    }
    return;
  }
  const agreement = await db.serviceAgreement.findUniqueOrThrow({
    where: { id: document.serviceAgreementId ?? '' },
    select: { id: true, status: true },
  });
  if (!canMoveAgreement(agreement.status, 'signed')) {
    throw new AppError('conflict', 'This agreement can no longer be signed', {
      logContext: { agreementId: agreement.id },
    });
  }
}

const RUNNING_JOB_STATUSES: readonly JobStatus[] = ['queued', 'running'];

/**
 * Records that the browser says it has sent a file, and queues its upload
 * check in the same transaction. Answers `pending` at once: the check runs in
 * the background (`document.check`) and the screen polls `readUploadCheck`.
 *
 * Asked again while a check is queued or running, it queues nothing more.
 * Asked again after the check gave up, it queues a new one ("check again").
 *
 * @param request.allowAgreement - Whether this caller may sign an agreement with the upload
 * @throws AppError not_found for a document not the student's; conflict when already checked or
 *   when its item or agreement no longer takes a file; forbidden for an agreement copy without permission
 */
export async function receiveUpload(
  work: FileWork,
  request: { studentId: string; documentId: string; allowAgreement: boolean },
): Promise<UploadCompletion> {
  const { db } = work;
  const row = await db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: request.studentId,
      purpose: { in: [...STUDENT_DOCUMENT_PURPOSES] },
    },
    select: {
      id: true,
      purpose: true,
      status: true,
      checklistItemId: true,
      serviceAgreementId: true,
      uploadReceivedAt: true,
    },
  });
  if (!row || !isStudentDocumentPurpose(row.purpose)) {
    throw notFound('Document', { documentId: request.documentId });
  }
  const document: ReceivedDocument = { ...row, purpose: row.purpose };
  if (document.purpose === 'agreement' && !request.allowAgreement) {
    throw new AppError('forbidden', 'You do not have permission to do this');
  }
  if (document.status !== 'pending_check') {
    throw new AppError('conflict', 'This upload has already been checked', {
      logContext: { documentId: document.id },
    });
  }
  await assertTargetAcceptsFile(db, document);
  const pending = {
    documentId: document.id,
    studentId: request.studentId,
    outcome: 'pending' as const,
    rejectionReason: null,
  };

  const latest = await latestJobOn(db, DOCUMENT_CHECK_JOB, document.id);
  if (latest && RUNNING_JOB_STATUSES.includes(latest.status)) return pending;

  if (document.uploadReceivedAt === null) {
    await db.document.update({
      where: { id: document.id },
      data: { uploadReceivedAt: work.now },
      select: { id: true },
    });
  }
  await enqueueJob(
    db,
    { orgId: work.auditActor.orgId, userId: work.auditActor.userId, requestId: work.requestId },
    DOCUMENT_CHECK_JOB,
    { studentId: request.studentId, documentId: document.id },
    work.now,
  );
  return pending;
}

/**
 * Where the upload check of one file stands, for the screen to poll:
 * `pending` while it is queued or running (or the file has not arrived),
 * `clean` once released, `rejected` with the reason, or `failed` when the
 * check gave up and the file stays in quarantine (upload it again, or ask
 * for the check again).
 *
 * @throws AppError not_found for a document not the student's
 */
export async function readUploadCheck(
  work: FileWork,
  request: { studentId: string; documentId: string },
): Promise<UploadCompletion> {
  const document = await work.db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: request.studentId,
      purpose: { in: [...STUDENT_DOCUMENT_PURPOSES] },
    },
    select: { id: true, status: true, rejectionReason: true },
  });
  if (!document) throw notFound('Document', { documentId: request.documentId });
  const base = { documentId: document.id, studentId: request.studentId };
  switch (document.status) {
    case 'current':
    case 'superseded':
      return { ...base, outcome: 'clean', rejectionReason: null };
    case 'rejected':
      return { ...base, outcome: 'rejected', rejectionReason: document.rejectionReason };
    case 'pending_check': {
      const latest = await latestJobOn(work.db, DOCUMENT_CHECK_JOB, document.id);
      const outcome = latest?.status === 'failed' ? 'failed' : 'pending';
      return { ...base, outcome, rejectionReason: null };
    }
  }
}

/**
 * Creates a short-lived link to one checked document. Only after the tenant
 * client has returned the record, and only for a released file: a file in
 * quarantine or rejected has no link. The route audits every link.
 *
 * @throws AppError not_found for a document not the student's or not released
 */
export async function createDocumentDownloadLink(
  work: FileWork,
  storage: DocumentStorage,
  request: { studentId: string; documentId: string },
): Promise<{ documentId: string; url: string; expiresInSeconds: number }> {
  const document = await work.db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: request.studentId,
      purpose: { in: [...STUDENT_DOCUMENT_PURPOSES] },
      status: { in: ['current', 'superseded'] },
    },
    select: { id: true, storageKey: true, storedKind: true },
  });
  if (!document?.storedKind) throw notFound('Document', { documentId: request.documentId });
  const url = storage.createDownloadUrl({
    orgId: work.auditActor.orgId,
    storageKey: document.storageKey,
    kind: document.storedKind,
    ttlSeconds: DOWNLOAD_LINK_SECONDS,
  });
  return { documentId: document.id, url, expiresInSeconds: DOWNLOAD_LINK_SECONDS };
}

/**
 * Every upload for one checklist item, newest first: current, superseded,
 * rejected and pending.
 *
 * @throws AppError not_found for an item not the student's; invalid_input for a bad cursor
 */
export async function listItemDocuments(
  work: FileWork,
  request: {
    studentId: string;
    itemId: string;
    page: { cursor?: string | undefined; limit: number };
  },
): Promise<{ items: DocumentVersion[]; nextCursor: string | null }> {
  const { db } = work;
  const { page } = request;
  assertIdCursor(page.cursor);
  const item = await loadItem(db, request.studentId, request.itemId);
  const rows: DocumentVersionRow[] = await db.document.findMany({
    where: {
      checklistItemId: item.id,
      studentId: request.studentId,
      purpose: 'checklist',
      ...(page.cursor ? { id: { lt: page.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: DOCUMENT_VERSION_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(db, pageRows.flatMap(documentMemberIds));
  return {
    items: pageRows.map((row) => toDocumentVersion(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
