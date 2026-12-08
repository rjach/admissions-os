import {
  canMoveAgreement,
  canMoveChecklistItem,
  isReadableDocumentType,
  type UploadRejectionReason,
} from '@aos/shared';
import { checkAiAvailability, DOCUMENT_EXTRACT, type AiGatewayDeps } from '../ai';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { enqueueJob, JobError, type JobContext, type JobPayload } from '../../platform/jobs';
import {
  checkUpload,
  type ReleasedFile,
  type UploadCheckDependencies,
} from '../../platform/storage/check-upload';
import {
  assertKeyInFolder,
  releasedKeyFor,
  type DocumentStorage,
  type StorageFolder,
} from '../../platform/storage/storage';
import { DOCUMENT_EXTRACT_JOB } from './document-job-kinds';
import { isStudentDocumentPurpose, STUDENT_DOCUMENT_PURPOSES } from './document-views';
import { refreshFileReviewState, revokeActiveApproval } from './file-state';
import { changedMeanwhile, type FileWork } from './file-work';

/**
 * The upload check as a background job (`document.check`). The completion
 * route only records that the file arrived and queues this job in its own
 * transaction. The job then:
 *
 * 1. Runs `checkUpload` outside any transaction: the scan may take a minute.
 * 2. In a short transaction, records the outcome on the document: a rejection
 *    with its reason (the job ends), or the clean file's new key and facts.
 * 3. In a second short transaction, makes the clean file the current version
 *    of its item or the signed copy of its agreement, and ends the job.
 *
 * Step 2 is what makes a retry safe: once the record holds the released key,
 * a later attempt goes straight to step 3 and never scans a file that is no
 * longer in quarantine. Every transaction checks the job's lease, so a worker
 * that lost its lease cannot write. Fails closed: a scan that could not
 * finish leaves the file in quarantine and the job retries, then fails.
 *
 * Audit events name the system as the actor and the person whose upload
 * queued the job as the one it acted for.
 */

export interface UploadCheckJobDependencies extends UploadCheckDependencies {
  storage: DocumentStorage;
  /** The AI gateway, to queue a reading after release when it is available. Absent: never. */
  ai?: AiGatewayDeps;
}

type CheckPayload = JobPayload<'studentId' | 'documentId'>;
type CheckContext = JobContext<CheckPayload>;

/** Failure codes of this job. Stored on the job; never a message. */
export const CHECK_FAILURES = {
  documentMissing: 'document_not_found',
  unfinished: 'check_unfinished',
  releasedUnrecorded: 'released_unrecorded',
} as const;

const PENDING_DOCUMENT_FIELDS = {
  id: true,
  purpose: true,
  status: true,
  storageKey: true,
  sha256: true,
  checklistItemId: true,
  serviceAgreementId: true,
  uploaderKind: true,
  uploadedByMemberId: true,
  uploadedByStudentId: true,
} as const;

interface PendingDocument {
  id: string;
  purpose: 'checklist' | 'agreement';
  status: 'pending_check' | 'rejected' | 'current' | 'superseded';
  storageKey: string;
  sha256: string | null;
  checklistItemId: string | null;
  serviceAgreementId: string | null;
  uploaderKind: 'member' | 'student';
  uploadedByMemberId: string | null;
  uploadedByStudentId: string | null;
}

function inFolder(storageKey: string, orgId: string, folder: StorageFolder): boolean {
  try {
    assertKeyInFolder(storageKey, orgId, folder);
    return true;
  } catch {
    return false;
  }
}

function fileWorkIn(context: CheckContext, transaction: TenantTransaction): FileWork {
  return {
    db: transaction,
    auditActor: systemAuditActor(context.job.orgId, context.enqueuedByUserId),
    memberId: null,
    requestId: context.requestId,
    now: context.now(),
  };
}

const documentResource = (documentId: string) => ({
  resourceType: 'document',
  resourceId: documentId,
});

async function rejectFile(
  context: CheckContext,
  document: PendingDocument,
  reason: UploadRejectionReason,
): Promise<void> {
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    const work = fileWorkIn(context, transaction);
    const updated = await transaction.document.updateMany({
      where: { id: document.id, status: 'pending_check' },
      data: { status: 'rejected', rejectionReason: reason, checkedAt: work.now },
    });
    if (updated.count !== 1) throw changedMeanwhile('upload', document.id);
    await recordAudit(transaction, work.auditActor, work.requestId, {
      action: 'document.check_reject',
      ...documentResource(document.id),
    });
    await context.completeIn(transaction);
  });
}

async function recordCleanFile(
  context: CheckContext,
  document: PendingDocument,
  file: ReleasedFile,
): Promise<void> {
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    const work = fileWorkIn(context, transaction);
    const updated = await transaction.document.updateMany({
      where: { id: document.id, status: 'pending_check', storageKey: document.storageKey },
      data: {
        storageKey: file.storageKey,
        storedKind: file.kind,
        bytes: file.bytes,
        format: file.format,
        pages: file.pages ?? null,
        sha256: file.sha256,
        checkedAt: work.now,
      },
    });
    if (updated.count !== 1) throw changedMeanwhile('upload', document.id);
    await recordAudit(transaction, work.auditActor, work.requestId, {
      action: 'document.check_clean',
      ...documentResource(document.id),
    });
  });
}

/**
 * The check could not finish. If the file is gone from quarantine but sits in
 * documents, an earlier attempt released it and could not record it: a person
 * must look, and retrying cannot help. Shared with the compliance file check.
 *
 * @param file - The organisation and the key the record holds
 * @param storage - The store, asked whether the released copy exists
 * @throws JobError `released_unrecorded` (no retry, reported) or `check_unfinished` (retried)
 */
export async function failUnfinishedCheck(
  file: { orgId: string; storageKey: string },
  storage: DocumentStorage,
): Promise<never> {
  const { orgId } = file;
  if (!inFolder(file.storageKey, orgId, 'quarantine')) {
    throw new JobError(CHECK_FAILURES.releasedUnrecorded, false, { report: true });
  }
  const releasedKey = releasedKeyFor(file.storageKey, orgId);
  // A store may throw before it returns a promise; either way, no answer is "not there".
  const released = await Promise.resolve()
    .then(() => storage.describe({ orgId, storageKey: releasedKey }))
    .then(
      () => true,
      () => false,
    );
  if (released) throw new JobError(CHECK_FAILURES.releasedUnrecorded, false, { report: true });
  throw new JobError(CHECK_FAILURES.unfinished, true);
}

/** Moves the item to `uploaded` with this file as its next version, superseding the last. */
async function attachToItem(work: FileWork, studentId: string, document: PendingDocument) {
  const { db } = work;
  const item = await db.checklistItem.findFirst({
    where: { id: document.checklistItemId ?? '', studentId },
    select: { id: true, status: true, versionCount: true, currentDocumentId: true },
  });
  if (!item || !canMoveChecklistItem(item.status, 'uploaded')) return false;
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
  await markReleased(db, document.id, { status: 'current', version });
  if (item.currentDocumentId !== null) {
    await db.document.update({
      where: { id: item.currentDocumentId },
      data: { status: 'superseded', supersededByDocumentId: document.id },
      select: { id: true },
    });
  }
  await revokeActiveApproval(work, studentId, 'document_changed');
  await refreshFileReviewState(work, studentId);
  return true;
}

/** Marks the agreement signed with this file as its signed copy, for the uploader. */
async function attachToAgreement(work: FileWork, studentId: string, document: PendingDocument) {
  const { db } = work;
  const agreement = await db.serviceAgreement.findFirst({
    where: { id: document.serviceAgreementId ?? '', studentId },
    select: { id: true, status: true },
  });
  if (!agreement || !canMoveAgreement(agreement.status, 'signed')) return false;
  const signed = await db.serviceAgreement.updateMany({
    where: { id: agreement.id, status: agreement.status },
    data: {
      status: 'signed',
      signedAt: work.now,
      signatureMethod: 'signed_copy_upload',
      signedDocumentId: document.id,
      signedRecordedByKind: document.uploaderKind,
      signedRecordedByMemberId:
        document.uploaderKind === 'member' ? document.uploadedByMemberId : null,
    },
  });
  if (signed.count !== 1) throw changedMeanwhile('agreement', agreement.id);
  await markReleased(db, document.id, { status: 'current', version: 1 });
  await recordAudit(db, work.auditActor, work.requestId, {
    action: 'agreement.sign',
    resourceType: 'agreement',
    resourceId: agreement.id,
  });
  return true;
}

async function markReleased(
  db: TenantTransaction,
  documentId: string,
  data: { status: 'current'; version: number } | { status: 'superseded' },
): Promise<void> {
  const updated = await db.document.updateMany({
    where: { id: documentId, status: 'pending_check' },
    data,
  });
  if (updated.count !== 1) throw changedMeanwhile('upload', documentId);
}

/** Whether to queue a reading of the released file: a checklist file of a type AI reads, with AI available. */
async function shouldReadAfterRelease(
  context: CheckContext,
  document: PendingDocument,
  ai: AiGatewayDeps | undefined,
): Promise<boolean> {
  if (!ai || document.purpose !== 'checklist' || document.checklistItemId === null) return false;
  const item = await context.db.checklistItem.findFirst({
    where: { id: document.checklistItemId, studentId: context.payload.studentId },
    select: { documentType: true },
  });
  if (!item || !isReadableDocumentType(item.documentType)) return false;
  const availability = await checkAiAvailability(DOCUMENT_EXTRACT, ai, {
    studentId: context.payload.studentId,
  });
  return availability.available;
}

async function attachReleasedFile(
  context: CheckContext,
  document: PendingDocument,
  deps: UploadCheckJobDependencies,
): Promise<void> {
  const { studentId } = context.payload;
  const readAfter = await shouldReadAfterRelease(context, document, deps.ai);
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    const work = fileWorkIn(context, transaction);
    const attached =
      document.purpose === 'checklist'
        ? await attachToItem(work, studentId, document)
        : await attachToAgreement(work, studentId, document);
    if (!attached) {
      // The item or agreement stopped taking a file while it was checked. The
      // clean file is kept, not current, and a person can upload it again.
      await markReleased(transaction, document.id, { status: 'superseded' });
    }
    await recordAudit(transaction, work.auditActor, work.requestId, {
      action: attached ? 'document.release' : 'document.release_unattached',
      ...documentResource(document.id),
    });
    if (attached && readAfter) {
      await enqueueJob(
        transaction,
        {
          orgId: context.job.orgId,
          userId: context.enqueuedByUserId,
          requestId: context.requestId,
        },
        DOCUMENT_EXTRACT_JOB,
        { studentId, documentId: document.id },
        work.now,
      );
    }
    await context.completeIn(transaction);
  });
}

/**
 * Runs the upload check of one document and records the outcome.
 *
 * @param context - The job: payload, tenant client, lease and clock
 * @param deps - Storage, scanner, logger and, optionally, the AI gateway
 * @throws JobError `document_not_found` (no retry), `check_unfinished` (retried),
 *   `released_unrecorded` (no retry: a person must look); AppError conflict when
 *   the record changed meanwhile (retried)
 */
export async function runUploadCheck(
  context: CheckContext,
  deps: UploadCheckJobDependencies,
): Promise<void> {
  const orgId = context.job.orgId;
  const row = await context.db.document.findFirst({
    where: {
      id: context.payload.documentId,
      studentId: context.payload.studentId,
      purpose: { in: [...STUDENT_DOCUMENT_PURPOSES] },
    },
    select: PENDING_DOCUMENT_FIELDS,
  });
  if (!row || !isStudentDocumentPurpose(row.purpose)) {
    throw new JobError(CHECK_FAILURES.documentMissing, false);
  }
  const found: PendingDocument = { ...row, purpose: row.purpose };
  // Already checked: an earlier attempt finished, or the route was asked twice.
  if (found.status !== 'pending_check') return;

  let document = found;
  const alreadyReleased = found.sha256 !== null && inFolder(found.storageKey, orgId, 'documents');
  if (!alreadyReleased) {
    const outcome = await checkUpload({ orgId, storageKey: found.storageKey }, deps);
    if (outcome.status === 'rejected') {
      if (outcome.reason === 'unreadable') {
        return failUnfinishedCheck({ orgId, storageKey: found.storageKey }, deps.storage);
      }
      await rejectFile(context, found, outcome.reason);
      return;
    }
    await recordCleanFile(context, found, outcome);
    document = { ...found, storageKey: outcome.storageKey, sha256: outcome.sha256 };
  }
  await attachReleasedFile(context, document, deps);
}
