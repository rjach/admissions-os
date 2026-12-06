import {
  canMoveAgreement,
  canMoveChecklistItem,
  type ChecklistItemStatus,
  type DocumentVersion,
  type UploadCompletion,
  type UploaderKind,
} from '@aos/shared';
import { recordAudit } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import {
  checkUpload,
  type ReleasedFile,
  type UploadCheckDependencies,
} from '../../platform/storage/check-upload';
import { assertKeyInFolder, type DocumentStorage } from '../../platform/storage/storage';
import { assertIdCursor } from '../students';
import { loadMemberNames } from '../members';
import { loadItem } from './checklist.service';
import {
  DOCUMENT_VERSION_FIELDS,
  documentMemberIds,
  toDocumentVersion,
  type DocumentVersionRow,
} from './document-views';
import { refreshFileReviewState, revokeActiveApproval } from './file-state';
import { changedMeanwhile, type FileWork } from './file-work';

/**
 * Uploads: a signed ticket sends the file from the browser straight to the
 * organisation's quarantine; completion runs the upload check and releases a
 * clean file to the documents folder. Fails closed: a file the check could not
 * finish stays in quarantine, and nothing can use it.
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

interface PendingDocument {
  id: string;
  purpose: 'checklist' | 'agreement';
  status: DocumentVersion['status'];
  storageKey: string;
  checklistItemId: string | null;
  serviceAgreementId: string | null;
}

function releasedFields(file: ReleasedFile, now: Date) {
  return {
    status: 'current' as const,
    storageKey: file.storageKey,
    storedKind: file.kind,
    bytes: file.bytes,
    format: file.format,
    pages: file.pages ?? null,
    sha256: file.sha256,
    checkedAt: now,
  };
}

async function markRejected(
  db: TenantTransaction,
  documentId: string,
  reason: Exclude<UploadCompletion['rejectionReason'], null>,
  now: Date,
): Promise<void> {
  const updated = await db.document.updateMany({
    where: { id: documentId, status: 'pending_check' },
    data: { status: 'rejected', rejectionReason: reason, checkedAt: now },
  });
  if (updated.count !== 1) throw changedMeanwhile('upload', documentId);
}

/** Refuses before the scan anything that could not accept a clean file afterwards. */
async function assertTargetAcceptsFile(db: TenantTransaction, document: PendingDocument) {
  if (document.purpose === 'checklist') {
    const item = await db.checklistItem.findUniqueOrThrow({
      where: { id: document.checklistItemId ?? '' },
      select: { id: true, status: true, versionCount: true, currentDocumentId: true },
    });
    if (!canMoveChecklistItem(item.status, 'uploaded')) {
      throw new AppError('conflict', 'This document does not take an upload now', {
        logContext: { itemId: item.id },
      });
    }
    return { kind: 'checklist' as const, item };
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
  return { kind: 'agreement' as const, agreement };
}

async function attachToItem(
  work: FileWork,
  studentId: string,
  document: PendingDocument,
  item: {
    id: string;
    status: ChecklistItemStatus;
    versionCount: number;
    currentDocumentId: string | null;
  },
  file: ReleasedFile,
): Promise<void> {
  const { db } = work;
  const version = item.versionCount + 1;
  // Conditional on the count read, so two uploads cannot take the same version.
  const moved = await db.checklistItem.updateMany({
    where: { id: item.id, versionCount: item.versionCount, status: item.status },
    data: {
      versionCount: version,
      status: 'uploaded',
      currentDocumentId: document.id,
      statusReason: null,
      reviewerMemberId: null,
      decidedByMemberId: null,
      decidedAt: null,
    },
  });
  if (moved.count !== 1) throw changedMeanwhile('document', item.id);
  await db.document.update({
    where: { id: document.id },
    data: { ...releasedFields(file, work.now), version },
    select: { id: true },
  });
  if (item.currentDocumentId !== null) {
    await db.document.update({
      where: { id: item.currentDocumentId },
      data: { status: 'superseded', supersededByDocumentId: document.id },
      select: { id: true },
    });
  }
  await revokeActiveApproval(work, studentId, 'document_changed');
  await refreshFileReviewState(work, studentId);
}

async function attachToAgreement(
  work: FileWork,
  document: PendingDocument,
  agreement: { id: string; status: 'draft' | 'sent' | 'signed' | 'void' },
  uploader: Uploader,
  file: ReleasedFile,
): Promise<void> {
  const { db } = work;
  const signed = await db.serviceAgreement.updateMany({
    where: { id: agreement.id, status: agreement.status },
    data: {
      status: 'signed',
      signedAt: work.now,
      signatureMethod: 'signed_copy_upload',
      signedDocumentId: document.id,
      signedRecordedByKind: uploader.kind,
      signedRecordedByMemberId: uploader.kind === 'member' ? uploader.memberId : null,
    },
  });
  if (signed.count !== 1) throw changedMeanwhile('agreement', agreement.id);
  await db.document.update({
    where: { id: document.id },
    data: { ...releasedFields(file, work.now), version: 1 },
    select: { id: true },
  });
  // A second regulated change in the same request: the agreement is now signed.
  await recordAudit(db, work.auditActor, work.requestId, {
    action: 'agreement.sign',
    resourceType: 'agreement',
    resourceId: agreement.id,
  });
}

/**
 * Runs the upload check on a file the browser says it has sent, and acts on
 * the result. A clean file becomes the current version of its item (the old
 * one is superseded, never overwritten) or the signed copy of its agreement.
 * A rejected file is deleted and recorded with the reason. A check that could
 * not finish leaves the file in quarantine: `pending`, and it may be retried.
 *
 * @param request.allowAgreement - Whether this caller may sign an agreement with the upload
 * @throws AppError not_found for a document not the student's; conflict when already checked or
 *   when its item or agreement no longer takes a file; forbidden for an agreement copy without permission
 */
export async function completeUpload(
  work: FileWork,
  deps: UploadDependencies,
  request: { studentId: string; documentId: string; uploader: Uploader; allowAgreement: boolean },
): Promise<UploadCompletion> {
  const { db } = work;
  const document: PendingDocument | null = await db.document.findFirst({
    where: { id: request.documentId, studentId: request.studentId },
    select: {
      id: true,
      purpose: true,
      status: true,
      storageKey: true,
      checklistItemId: true,
      serviceAgreementId: true,
    },
  });
  if (!document) throw notFound('Document', { documentId: request.documentId });
  if (document.purpose === 'agreement' && !request.allowAgreement) {
    throw new AppError('forbidden', 'You do not have permission to do this');
  }
  if (document.status !== 'pending_check') {
    throw new AppError('conflict', 'This upload has already been checked', {
      logContext: { documentId: document.id },
    });
  }
  const target = await assertTargetAcceptsFile(db, document);
  const result = { documentId: document.id, studentId: request.studentId };

  const outcome = await checkUpload(
    { orgId: work.auditActor.orgId, storageKey: document.storageKey },
    deps,
  );
  if (outcome.status === 'rejected') {
    if (outcome.reason === 'unreadable') {
      return { ...result, outcome: 'pending', rejectionReason: null };
    }
    await markRejected(db, document.id, outcome.reason, work.now);
    return { ...result, outcome: 'rejected', rejectionReason: outcome.reason };
  }
  if (target.kind === 'checklist') {
    await attachToItem(work, request.studentId, document, target.item, outcome);
  } else {
    await attachToAgreement(work, document, target.agreement, request.uploader, outcome);
  }
  return { ...result, outcome: 'clean', rejectionReason: null };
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
