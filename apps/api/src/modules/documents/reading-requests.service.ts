import {
  AI_READING_UNAVAILABLE_EXPLANATIONS_EN,
  isReadableDocumentType,
  type AiReadingStatus,
  type ReadingFailure,
  type ReadingJob,
  type ReadingRequestResult,
} from '@aos/shared';
import { checkAiAvailability, DOCUMENT_EXTRACT, type AiGatewayDeps } from '../ai';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob, latestJobOn, latestJobsOn, type JobState } from '../../platform/jobs';
import { DOCUMENT_EXTRACT_JOB } from './document-job-kinds';
import { loadVisibleFile, type StaffFileWork } from './file-work';

/**
 * "Read this document": a person asks AI to read one current checklist file.
 * The route queues a `document.extract` job and answers at once; the model is
 * never called inside the request.
 */

/** Whether AI reading is available for one student, and if not, the first reason a person can act on. */
export async function aiReadingStatus(
  ai: AiGatewayDeps | undefined,
  studentId: string,
): Promise<AiReadingStatus> {
  if (!ai) {
    return {
      available: false,
      reason: 'not_set_up',
      explanationEn: AI_READING_UNAVAILABLE_EXPLANATIONS_EN.not_set_up,
    };
  }
  const availability = await checkAiAvailability(DOCUMENT_EXTRACT, ai, { studentId });
  if (availability.available) return { available: true, reason: null, explanationEn: null };
  return {
    available: false,
    reason: availability.reason,
    explanationEn: AI_READING_UNAVAILABLE_EXPLANATIONS_EN[availability.reason],
  };
}

const FAILURE_BY_CODE: Readonly<Record<string, ReadingFailure>> = {
  disabled: 'turned_off',
  unavailable: 'not_set_up',
  consent_missing: 'consent_missing',
  budget_exhausted: 'budget_used',
  provider_error: 'ai_did_not_answer',
  timeout: 'ai_did_not_answer',
  lease_expired: 'ai_did_not_answer',
  model_refused: 'answer_not_usable',
  output_invalid: 'answer_not_usable',
  wording_blocked: 'answer_not_usable',
  input_invalid: 'answer_not_usable',
  input_too_large: 'file_not_readable',
  file_not_readable: 'file_not_readable',
  type_not_read: 'file_not_readable',
  document_not_current: 'document_replaced',
};

/**
 * A reading job as the screen shows it: waiting, running, or given up with a
 * reason a person can act on. A finished reading is shown as its extraction.
 *
 * @param state - The latest `document.extract` job on the document, if any
 */
export function readingJobView(state: JobState | undefined | null): ReadingJob | null {
  if (!state) return null;
  switch (state.status) {
    case 'queued':
    case 'running':
      return { status: state.status, failure: null };
    case 'failed':
      return {
        status: 'failed',
        failure: FAILURE_BY_CODE[state.lastErrorCode ?? ''] ?? 'something_went_wrong',
      };
    case 'succeeded':
      return null;
  }
}

/**
 * The latest reading job of each document, in one query.
 *
 * @param db - The tenant client
 * @param documentIds - Bounded by the student's checklist items
 */
export async function readingJobsOf(
  db: StaffFileWork['db'],
  documentIds: readonly string[],
): Promise<ReadonlyMap<string, JobState>> {
  return latestJobsOn(db, DOCUMENT_EXTRACT_JOB, documentIds);
}

/**
 * Queues a reading of one current checklist file. Refused at once, with the
 * reason, when AI reading is not available for the student, so nobody waits
 * for a job that cannot run. A reading already queued or running is not
 * queued twice. The route writes `document.read_request`.
 *
 * @throws AppError not_found outside scope or for a document that is not the student's current
 *   checklist file; invalid_input for a type AI does not read; ai_unavailable with the reason
 */
export async function requestDocumentReading(
  work: StaffFileWork,
  ai: AiGatewayDeps | undefined,
  request: { studentId: string; documentId: string },
): Promise<ReadingRequestResult> {
  const student = await loadVisibleFile(work, request.studentId);
  const document = await work.db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: student.id,
      purpose: 'checklist',
      status: 'current',
    },
    select: { id: true, checklistItemId: true },
  });
  if (!document?.checklistItemId) throw notFound('Document', { documentId: request.documentId });
  const item = await work.db.checklistItem.findFirst({
    where: { id: document.checklistItemId, studentId: student.id },
    select: { documentType: true },
  });
  if (!item) throw notFound('Document', { documentId: request.documentId });
  if (!isReadableDocumentType(item.documentType)) {
    throw new AppError('invalid_input', 'AI does not read this document type yet', {
      issues: [{ path: 'documentId', message: 'Read this document by hand' }],
    });
  }
  const status = await aiReadingStatus(ai, student.id);
  if (!status.available) {
    throw new AppError('ai_unavailable', status.explanationEn ?? 'AI reading is not available', {
      logContext: { reason: status.reason ?? 'unknown' },
    });
  }

  const result = { studentId: student.id, documentId: document.id };
  const latest = await latestJobOn(work.db, DOCUMENT_EXTRACT_JOB, document.id);
  if (latest?.status === 'queued' || latest?.status === 'running') {
    return { ...result, status: latest.status };
  }
  await enqueueJob(
    work.db,
    { orgId: work.actor.orgId, userId: work.actor.userId, requestId: work.requestId },
    DOCUMENT_EXTRACT_JOB,
    { studentId: student.id, documentId: document.id },
    work.now,
  );
  return { ...result, status: 'queued' };
}
