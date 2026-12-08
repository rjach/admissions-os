import {
  ChecklistChangeResultSchema,
  ChecklistItemChangeResultSchema,
  DocumentChangeResultSchema,
  DownloadLinkSchema,
  FileApprovalResultSchema,
  RevealedChecklistFactsSchema,
  UploadCompletionSchema,
  UploadTicketSchema,
  type GenerateChecklistBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';
import { pollUploadCheck, UPLOAD_CHECK_POLL_MS, type UploadChecker } from './upload-polling';

/*
  Changes to a student's file: the checklist, uploads, review decisions and
  file approval. POSTs that take no input send {} because the API refuses an
  empty JSON body.
*/

const NO_INPUT = {};

function studentPath(studentId: string): string {
  return `/students/${segment(studentId)}`;
}

function itemPath(studentId: string, itemId: string): string {
  return `${studentPath(studentId)}/checklist/items/${segment(itemId)}`;
}

function documentPath(studentId: string, documentId: string): string {
  return `${studentPath(studentId)}/documents/${segment(documentId)}`;
}

/** Builds or rebuilds the checklist from the country packs and the facts given. */
export function generateChecklist(studentId: string, body: GenerateChecklistBody) {
  return apiRequest(`${studentPath(studentId)}/checklist`, ChecklistChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/**
 * Reads the facts the checklist was built from. Audited: the facts include a
 * prior visa refusal. The answer lives only in the mutation that asked.
 */
export function revealChecklistFacts(studentId: string) {
  return apiRequest(
    `${studentPath(studentId)}/checklist/reveal-facts`,
    RevealedChecklistFactsSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** Asks for one more document type from the student's corridor packs. */
export function addChecklistItem(studentId: string, documentType: string) {
  return apiRequest(`${studentPath(studentId)}/checklist/items`, ChecklistItemChangeResultSchema, {
    method: 'POST',
    body: { documentType },
  });
}

export function markItemNotApplicable(studentId: string, itemId: string, reason: string) {
  return apiRequest(
    `${itemPath(studentId, itemId)}/not-applicable`,
    ChecklistItemChangeResultSchema,
    { method: 'POST', body: { reason } },
  );
}

/** Asks for an item marked not applicable again. */
export function reopenItem(studentId: string, itemId: string) {
  return apiRequest(`${itemPath(studentId, itemId)}/reopen`, ChecklistItemChangeResultSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** A one-time permission to send one file for this item straight to storage. */
export function requestItemUploadTicket(studentId: string, itemId: string) {
  return apiRequest(`${itemPath(studentId, itemId)}/upload-ticket`, UploadTicketSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/**
 * Tells the API the file has reached storage, so it runs the upload check.
 * Also completes the signed copy of an agreement.
 */
export function completeUpload(studentId: string, documentId: string) {
  return apiRequest(`${documentPath(studentId, documentId)}/complete`, UploadCompletionSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

function readUploadCheck(studentId: string, documentId: string, signal?: AbortSignal) {
  return apiRequest(`${documentPath(studentId, documentId)}/check`, UploadCompletionSchema, {
    ...(signal ? { signal } : {}),
  });
}

/**
 * The upload check runs as a background job. This asks for its outcome until
 * it is no longer pending, or until about a minute has passed, and returns the
 * last answer. A file still pending stays unusable; the person can ask again.
 *
 * @param signal - Stops waiting when the person leaves the screen
 * @returns The last outcome: clean, rejected, failed or still pending
 */
export function waitForUploadCheck(
  studentId: string,
  documentId: string,
  signal?: AbortSignal,
  pollMs = UPLOAD_CHECK_POLL_MS,
) {
  return pollUploadCheck(
    (readSignal) => readUploadCheck(studentId, documentId, readSignal),
    signal,
    pollMs,
  );
}

/**
 * Completes the upload, then waits for its check. Calling it again after the
 * check failed queues a new check.
 */
export async function completeAndCheckUpload(
  studentId: string,
  documentId: string,
  signal?: AbortSignal,
) {
  const completion = await completeUpload(studentId, documentId);
  if (completion.outcome !== 'pending') return completion;
  return waitForUploadCheck(studentId, documentId, signal);
}

/** The upload checker for one student's documents and agreements. */
export function studentUploadChecker(studentId: string): UploadChecker {
  return {
    completeAndCheck: (documentId, signal) => completeAndCheckUpload(studentId, documentId, signal),
    waitForCheck: (documentId) => waitForUploadCheck(studentId, documentId),
  };
}

/**
 * A link that downloads one document and expires within minutes. Audited per
 * link. Use it at once; never store, cache or share it.
 */
export function createDownloadLink(studentId: string, documentId: string) {
  return apiRequest(`${documentPath(studentId, documentId)}/download-link`, DownloadLinkSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Marks the document as opened by this reviewer, so colleagues see who is looking. */
export function startDocumentReview(studentId: string, documentId: string) {
  return apiRequest(
    `${documentPath(studentId, documentId)}/start-review`,
    DocumentChangeResultSchema,
    {
      method: 'POST',
      body: NO_INPUT,
    },
  );
}

export function approveDocument(studentId: string, documentId: string) {
  return apiRequest(`${documentPath(studentId, documentId)}/approve`, DocumentChangeResultSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Sends the document back with a reason the student reads. */
export function returnDocument(studentId: string, documentId: string, reason: string) {
  return apiRequest(`${documentPath(studentId, documentId)}/return`, DocumentChangeResultSchema, {
    method: 'POST',
    body: { reason },
  });
}

/** A named person approves the whole file as complete and consistent. */
export function approveFile(studentId: string) {
  return apiRequest(`${studentPath(studentId)}/file-approval`, FileApprovalResultSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

export function revokeFileApproval(studentId: string, reason: string) {
  return apiRequest(`${studentPath(studentId)}/file-approval/revoke`, FileApprovalResultSchema, {
    method: 'POST',
    body: { reason },
  });
}
