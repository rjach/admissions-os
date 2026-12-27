import { STUDENT_STAGE_GATES, type StudentStageGate } from '@aos/shared';
import { ApiError } from './api-client';
import { FILE_APPROVAL_BLOCKER_LABELS } from './document-labels';
import { StorageUploadError } from './storage-upload';
import { restrictionMessage } from './restricted-errors';

/*
  Sentences for failures in the documents area. Screens switch on the error
  code and the issue path, never on the server's message text.
*/

export const STORAGE_NOT_SET_UP =
  'File storage is not set up yet, so files cannot be uploaded or opened. Ask the owner to finish the setup.';

/** What a reason must and must not say. Shown when the API refuses the wording. */
export const REASON_WORDING_GUIDANCE =
  'Say what is missing or what differs. Do not promise an outcome or say whether a document or a person is genuine.';

function hasIssueAt(error: ApiError, path: string): boolean {
  return error.issues?.some((issue) => issue.path === path) ?? false;
}

/**
 * The sentence for a failed change in the documents area.
 *
 * @param error - What the mutation threw
 * @param fallback - The whole sentence when nothing more specific applies, such as "Could not approve the document. Try again."
 */
export function documentFailureMessage(error: unknown, fallback: string): string {
  // A suspension or a read-only support session is said in its own words, before anything else.
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (error instanceof StorageUploadError) {
    if (error.failure === 'aborted') return 'The upload was cancelled.';
    if (error.failure === 'unreadable') {
      return 'This file could not be stored. Check that it opens on your device, then save or scan it again and upload the new copy.';
    }
    if (error.failure === 'refused') {
      return 'Storage refused the file. Try again; if it keeps happening, tell support.';
    }
    return 'The upload stopped. Check your connection and try again.';
  }
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'storage_not_configured') return STORAGE_NOT_SET_UP;
  if (error.code === 'forbidden') return 'Your role cannot do this.';
  if (error.code === 'not_found')
    return 'This is no longer available. The file has been refreshed.';
  if (error.code === 'conflict') return conflictMessage(error);
  if (error.code !== 'invalid_input') return fallback;
  if (hasIssueAt(error, 'body.reason')) return REASON_WORDING_GUIDANCE;
  if (hasIssueAt(error, 'student.destinationCountry')) {
    return 'Record the student’s destination on their profile first.';
  }
  return fallback;
}

function conflictMessage(error: ApiError): string {
  const blocker = error.issues?.find((issue) => issue.path === 'file')?.message;
  if (blocker) return FILE_APPROVAL_BLOCKER_LABELS[blocker] ?? 'The file cannot be approved yet.';
  return 'Someone changed this while you were looking. The file has been refreshed; try again.';
}

/**
 * The gates a refused stage move names, such as a signed agreement. Empty
 * when the refusal was not about gates.
 */
export function refusedGates(error: unknown): StudentStageGate[] {
  if (!(error instanceof ApiError) || error.code !== 'conflict') return [];
  return (error.issues ?? [])
    .filter((issue) => issue.path === 'gate')
    .map((issue) => STUDENT_STAGE_GATES.find((gate) => gate === issue.message))
    .filter((gate): gate is StudentStageGate => gate !== undefined);
}

/**
 * The sentence for a failed AI reading, reveal, decision or check. AI being
 * unavailable is said plainly, with what still works.
 *
 * @param error - What the mutation threw
 * @param fallback - The whole sentence when nothing more specific applies
 */
export function documentAiFailureMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.code === 'ai_unavailable') {
    return 'AI reading is not available right now. Read the document yourself; review and approval work as usual.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Someone decided this while you were looking. The findings have been refreshed.';
  }
  return documentFailureMessage(error, fallback);
}
