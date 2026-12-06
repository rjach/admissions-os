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
