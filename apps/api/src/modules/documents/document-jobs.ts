import {
  AiGatewayError,
  checkAiAvailability,
  DOCUMENT_CONSISTENCY,
  type AiGatewayDeps,
  type AiRunOutcome,
} from '../ai';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import type { FieldKey } from '../../platform/field-encryption';
import {
  enqueueJob,
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import { loadMembersByUserId } from '../members';
import { prepareComparison, recordComparison } from './document-ai.service';
import {
  DOCUMENT_CHECK_JOB,
  DOCUMENT_COMPARE_JOB,
  DOCUMENT_EXTRACT_JOB,
} from './document-job-kinds';
import {
  modelNameComparer,
  readDocumentWithModel,
  saveDocumentReading,
  type DocumentReadingDependencies,
} from './document-reading.service';
import type { FileWork } from './file-work';
import { runUploadCheck, type UploadCheckJobDependencies } from './upload-check.service';

/**
 * The documents area's background jobs, for server.ts to register:
 *
 * - `document.check`: the upload check (upload-check.service.ts).
 * - `document.extract`: a model reads one current checklist file. The model is
 *   called outside any transaction; the reading is saved in a short one with
 *   its audit event, and a `document.compare` job is queued with it.
 * - `document.compare`: the consistency comparison of one student's current
 *   readings. Names in different scripts go to the model only when AI is
 *   available for the student; otherwise they are left for a person.
 */

export interface DocumentJobDependencies extends UploadCheckJobDependencies {
  fieldKey: FieldKey;
  /** The AI gateway. Absent: reading jobs fail as not set up, and nothing queues them. */
  ai?: AiGatewayDeps;
}

/** Gateway outcomes another attempt could change: the provider was down or slow. */
const RETRIED_OUTCOMES: ReadonlySet<AiRunOutcome> = new Set(['provider_error', 'timeout']);

/** Failure codes of the reading job besides the gateway's own outcomes. */
export const READING_JOB_FAILURES = {
  notSetUp: 'unavailable',
  documentReplaced: 'document_not_current',
  typeNotRead: 'type_not_read',
  fileNotReadable: 'file_not_readable',
  answerNotUsable: 'output_invalid',
} as const;

/** Expected refusals of the reading service, none of which another attempt would change. */
const READING_FAILURE_BY_APP_ERROR: ReadonlyMap<string, string> = new Map([
  ['not_found', READING_JOB_FAILURES.documentReplaced],
  ['invalid_input', READING_JOB_FAILURES.typeNotRead],
  ['ai_unavailable', READING_JOB_FAILURES.fileNotReadable],
  ['ai_output_rejected', READING_JOB_FAILURES.answerNotUsable],
]);

/**
 * What a reading failure means for the job. A fault of our own (bytes that
 * differ from the scanned file) is not mapped: the runner retries and reports it.
 */
function readingFailure(error: unknown): unknown {
  if (error instanceof AiGatewayError) {
    return new JobError(error.outcome, RETRIED_OUTCOMES.has(error.outcome));
  }
  if (!(error instanceof AppError)) return error;
  const code = READING_FAILURE_BY_APP_ERROR.get(error.code);
  return code === undefined ? error : new JobError(code, false);
}

function jobFileWork(context: JobContext<unknown>, db: TenantTransaction): FileWork {
  return {
    db,
    auditActor: systemAuditActor(context.job.orgId, context.enqueuedByUserId),
    memberId: null,
    requestId: context.requestId,
    now: context.now(),
  };
}

/** The membership of the person who asked, or null for a reading queued after release. */
async function requesterMemberId(context: JobContext<unknown>): Promise<string | null> {
  const userId = context.enqueuedByUserId;
  if (userId === null) return null;
  const members = await loadMembersByUserId(context.db, [userId]);
  return members.get(userId)?.id ?? null;
}

/**
 * Reads one document with the model and saves the reading.
 *
 * @throws JobError with the gateway outcome or a reading failure code; retried only when the provider failed
 */
export async function runDocumentExtract(
  context: JobContext<JobPayload<'studentId' | 'documentId'>>,
  deps: DocumentJobDependencies,
): Promise<void> {
  const { ai } = deps;
  if (!ai) throw new JobError(READING_JOB_FAILURES.notSetUp, false);
  const orgId = context.job.orgId;
  const readingDeps: Pick<DocumentReadingDependencies, 'ai' | 'storage'> = {
    ai,
    storage: deps.storage,
  };
  const reading = await readDocumentWithModel(
    { db: context.db, orgId },
    readingDeps,
    context.payload,
  ).catch((error: unknown) => {
    throw readingFailure(error);
  });
  const requestedBy = await requesterMemberId(context);
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    const work = jobFileWork(context, transaction);
    const extractionId = await saveDocumentReading(
      { db: transaction, orgId },
      deps.fieldKey,
      reading,
      requestedBy,
    );
    await recordAudit(transaction, work.auditActor, work.requestId, {
      action: 'document.extract',
      resourceType: 'document_extraction',
      resourceId: extractionId,
    });
    await enqueueJob(
      transaction,
      { orgId, userId: context.enqueuedByUserId, requestId: context.requestId },
      DOCUMENT_COMPARE_JOB,
      { studentId: reading.studentId },
      work.now,
    );
    await context.completeIn(transaction);
  });
}

/**
 * Compares one student's current readings and records findings.
 *
 * @throws JobError with the gateway outcome when the name comparison fails; retried only when the provider failed
 */
export async function runDocumentCompare(
  context: JobContext<JobPayload<'studentId'>>,
  deps: DocumentJobDependencies,
): Promise<void> {
  const { studentId } = context.payload;
  const student = await context.db.student.findFirst({
    where: { id: studentId },
    select: { id: true },
  });
  if (!student) throw new JobError('student_not_found', false);
  const nameModelAvailable =
    deps.ai !== undefined &&
    (await checkAiAvailability(DOCUMENT_CONSISTENCY, deps.ai, { studentId })).available;
  const readWork = jobFileWork(context, context.db);
  const prepared = await prepareComparison(
    readWork,
    {
      fieldKey: deps.fieldKey,
      ...(nameModelAvailable && deps.ai
        ? { compareNames: modelNameComparer(deps.ai, studentId) }
        : {}),
    },
    studentId,
  ).catch((error: unknown) => {
    throw readingFailure(error);
  });
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    const work = jobFileWork(context, transaction);
    await recordComparison(work, { fieldKey: deps.fieldKey }, prepared);
    await recordAudit(transaction, work.auditActor, work.requestId, {
      action: 'consistency.run',
      resourceType: 'student',
      resourceId: studentId,
    });
    await context.completeIn(transaction);
  });
}

/**
 * Every job of the documents area, with its dependencies.
 *
 * @param deps - Storage, scanner, logger, field key and, optionally, the AI gateway
 * @returns The jobs, for the runner's registry
 */
export function documentJobs(deps: DocumentJobDependencies): RegisteredJob[] {
  return [
    handleJob(DOCUMENT_CHECK_JOB, (context) => runUploadCheck(context, deps)),
    handleJob(DOCUMENT_EXTRACT_JOB, (context) => runDocumentExtract(context, deps)),
    handleJob(DOCUMENT_COMPARE_JOB, (context) => runDocumentCompare(context, deps)),
  ];
}
