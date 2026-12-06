import { createHash } from 'node:crypto';
import {
  EXTRACTION_FIELDS,
  EXTRACTION_FIELDS_BY_TYPE,
  isReadableDocumentType,
  type ExtractionFieldKey,
} from '@aos/shared';
import {
  AiGatewayError,
  DOCUMENT_CONSISTENCY,
  DOCUMENT_EXTRACT,
  encodeNamePairs,
  MAX_NAME_PAIRS_PER_CALL,
  runAi,
  type AiGatewayDeps,
  type AttachmentMediaType,
  type DocumentExtractOutput,
  type ExtractedFieldOutput,
} from '../ai';
import { AppError, notFound } from '../../platform/errors';
import { type DocumentStorage, type StoredFileKind } from '../../platform/storage/storage';
import { fieldNeedsPerson, type CrossScriptPair, type ReadValue } from './consistency';
import { sealReadValues, type StoredFieldSummary } from './document-ai-records';
import { type DocumentAiDependencies, type NameComparer } from './document-ai.service';
import { loadVisibleFile, type FileWork, type StaffFileWork } from './file-work';

/**
 * Asking a model to read a document (`docs/07-ai-system.md`, feature 1), and
 * to compare names across scripts (feature 2).
 *
 * Run by the `document.extract` background job (document-jobs.ts): a model
 * reading a passport takes longer than a request's transaction may stay open,
 * so the job calls the model outside any transaction and saves the reading in
 * a short one. The gateway still refuses every call until the organisation's
 * AI flag is on and the student's consent is recorded (area 8).
 */

export interface DocumentReadingDependencies extends DocumentAiDependencies {
  ai: AiGatewayDeps;
  storage: Pick<DocumentStorage, 'openReadStream'>;
}

/** The store's format names for the file types a model reads. HEIC is not one of them. */
const MEDIA_TYPES: Readonly<Record<string, AttachmentMediaType>> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

function unreadableFile(documentId: string): AppError {
  return new AppError('ai_unavailable', 'AI cannot read this file. Read it by hand.', {
    logContext: { documentId },
  });
}

/**
 * The current file of one of the student's checklist items, with what the
 * model needs. Scope is the caller's: a route checks the person may see the
 * student; a job runs only what such a route queued.
 *
 * @throws AppError not_found for anything but a current checklist file of the student
 */
async function loadCurrentFile(
  db: FileWork['db'],
  request: { studentId: string; documentId: string },
) {
  const document = await db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: request.studentId,
      purpose: 'checklist',
      status: 'current',
    },
    select: {
      id: true,
      checklistItemId: true,
      storageKey: true,
      storedKind: true,
      format: true,
      pages: true,
      bytes: true,
      sha256: true,
    },
  });
  if (!document?.checklistItemId) throw notFound('Document', { documentId: request.documentId });
  const item = await db.checklistItem.findFirst({
    where: { id: document.checklistItemId, studentId: request.studentId },
    select: { id: true, documentType: true },
  });
  if (!item) throw notFound('Document', { documentId: request.documentId });
  return { studentId: request.studentId, document, item };
}

/**
 * Reads the stored bytes, refusing more than the store said the file holds,
 * and checks they are the bytes the upload check scanned.
 *
 * @throws AppError internal when the bytes differ from the scanned file
 */
async function readCheckedBytes(
  storage: DocumentReadingDependencies['storage'],
  file: {
    orgId: string;
    documentId: string;
    storageKey: string;
    kind: StoredFileKind;
    format: string;
    bytes: number;
    sha256: string;
  },
): Promise<Uint8Array> {
  const stream = await storage.openReadStream({
    orgId: file.orgId,
    storageKey: file.storageKey,
    kind: file.kind,
    format: file.format,
  });
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    if (!(chunk instanceof Uint8Array)) throw new TypeError('The stored file is not a byte stream');
    total += chunk.length;
    if (total > file.bytes) break;
    chunks.push(Buffer.from(chunk));
  }
  const bytes = Buffer.concat(chunks);
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (total !== file.bytes || digest !== file.sha256) {
    throw new AppError('internal', 'Something went wrong', {
      logContext: { documentId: file.documentId, reason: 'stored_bytes_differ_from_scanned' },
    });
  }
  return new Uint8Array(bytes);
}

/**
 * Checks the model's answer against the type it was asked for. Structured
 * output already matched the schema; this is what the schema cannot know.
 *
 * @throws AppError ai_output_rejected when it does not fit
 */
function assertFitsType(
  output: DocumentExtractOutput,
  expected: readonly ExtractionFieldKey[],
  pages: number,
): void {
  const keys = output.fields.map((field) => field.key).sort();
  const fits =
    JSON.stringify(keys) === JSON.stringify([...expected].sort()) &&
    output.fields.every(
      (field) =>
        (field.page === null || field.page <= pages) &&
        (field.date === null || EXTRACTION_FIELDS[field.key].kind === 'date'),
    );
  if (!fits) {
    throw new AppError('ai_output_rejected', 'The AI answer was not usable', {
      logContext: { reason: 'fields_do_not_fit_type' },
    });
  }
}

function toReadValue(field: ExtractedFieldOutput): ReadValue | undefined {
  if (field.status !== 'read' || field.valueAsWritten === null) return undefined;
  return {
    key: field.key,
    valueAsWritten: field.valueAsWritten,
    script: field.script,
    date: field.date,
  };
}

function toSummary(field: ExtractedFieldOutput, value: ReadValue | undefined): StoredFieldSummary {
  return {
    key: field.key,
    status: field.status,
    confidence: field.confidence,
    calendar: field.date?.calendar ?? null,
    page: field.page,
    region: field.region,
    needsPerson: fieldNeedsPerson(field, value),
  };
}

/** What a model read from one file, ready to save. Values are sealed only on save. */
export interface DocumentReading {
  studentId: string;
  documentId: string;
  checklistItemId: string;
  documentType: string;
  aiRunId: string;
  model: string;
  promptVersion: string;
  readability: DocumentExtractOutput['readability'];
  qualityNotes: DocumentExtractOutput['qualityNotes'];
  instructionsFound: boolean;
  fields: StoredFieldSummary[];
  values: ReadValue[];
}

/**
 * Asks a model to read the current file of one checklist item. Saves
 * nothing: a model call takes longer than a transaction may stay open, so the
 * caller saves the reading afterwards with `saveDocumentReading`.
 *
 * @param work - The tenant client (outside a transaction) and the organisation
 * @param dependencies - Gateway and storage
 * @param request - The student (already in the caller's scope) and the document
 * @throws AppError not_found for a document that is not the student's current checklist file;
 *   invalid_input for a type AI does not read; ai_unavailable (switched off, no consent, budget,
 *   provider down, a file type it cannot read); ai_output_rejected for an answer that does not fit
 */
export async function readDocumentWithModel(
  work: { db: FileWork['db']; orgId: string },
  dependencies: Pick<DocumentReadingDependencies, 'ai' | 'storage'>,
  request: { studentId: string; documentId: string },
): Promise<DocumentReading> {
  const { studentId, document, item } = await loadCurrentFile(work.db, request);
  const documentType = item.documentType;
  if (!isReadableDocumentType(documentType)) {
    throw new AppError('invalid_input', 'AI does not read this document type yet', {
      issues: [{ path: 'documentId', message: 'Read this document by hand' }],
    });
  }
  const mediaType = MEDIA_TYPES[document.format ?? ''];
  if (!mediaType || !document.storedKind || document.bytes === null || document.sha256 === null) {
    throw unreadableFile(document.id);
  }
  const pages = document.pages ?? 1;
  const bytes = await readCheckedBytes(dependencies.storage, {
    orgId: work.orgId,
    documentId: document.id,
    storageKey: document.storageKey,
    kind: document.storedKind,
    format: document.format ?? '',
    bytes: document.bytes,
    sha256: document.sha256,
  });

  const result = await runAi(DOCUMENT_EXTRACT, { documentType }, dependencies.ai, {
    studentId,
    attachment: { mediaType, bytes, pages },
  });
  assertFitsType(result.output, EXTRACTION_FIELDS_BY_TYPE[documentType], pages);

  const values = result.output.fields.flatMap((field) => {
    const value = toReadValue(field);
    return value ? [value] : [];
  });
  return {
    studentId,
    documentId: document.id,
    checklistItemId: item.id,
    documentType,
    aiRunId: result.aiRunId,
    model: result.model,
    promptVersion: result.promptVersion,
    readability: result.output.readability,
    qualityNotes: result.output.qualityNotes,
    instructionsFound: result.output.instructionsFound,
    fields: result.output.fields.map((field) => toSummary(field, toReadValue(field))),
    values,
  };
}

/**
 * Saves a reading against its file, values sealed. The earlier reading of the
 * same file stays, no longer current. Nothing about the student or the item changes.
 *
 * @param work - The transaction and the organisation
 * @param fieldKey - The key values are sealed with
 * @param reading - What the model read
 * @param requestedByMemberId - Who asked, or null for a reading after release
 * @returns The new reading's ID
 */
export async function saveDocumentReading(
  work: { db: FileWork['db']; orgId: string },
  fieldKey: DocumentAiDependencies['fieldKey'],
  reading: DocumentReading,
  requestedByMemberId: string | null,
): Promise<string> {
  await work.db.documentExtraction.updateMany({
    where: { documentId: reading.documentId, current: true },
    data: { current: false },
  });
  const created = await work.db.documentExtraction.create({
    data: {
      orgId: work.orgId,
      studentId: reading.studentId,
      documentId: reading.documentId,
      checklistItemId: reading.checklistItemId,
      documentType: reading.documentType,
      aiRunId: reading.aiRunId,
      model: reading.model,
      promptVersion: reading.promptVersion,
      readability: reading.readability,
      qualityNotes: reading.qualityNotes,
      instructionsFound: reading.instructionsFound,
      fields: reading.fields,
      valuesSealed: sealReadValues(fieldKey, work.orgId, reading.values),
      requestedByMemberId,
      current: true,
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Asks a model to read the current file of one checklist item and saves the
 * reading, in one go. For callers that hold no transaction open across the
 * call; the background job uses the two steps above.
 *
 * @throws AppError not_found outside scope, and every failure of `readDocumentWithModel`
 */
export async function extractDocument(
  work: StaffFileWork,
  dependencies: DocumentReadingDependencies,
  request: { studentId: string; documentId: string },
): Promise<{ studentId: string; documentId: string; extractionId: string }> {
  const student = await loadVisibleFile(work, request.studentId);
  const orgWork = { db: work.db, orgId: work.actor.orgId };
  const reading = await readDocumentWithModel(orgWork, dependencies, {
    studentId: student.id,
    documentId: request.documentId,
  });
  const extractionId = await saveDocumentReading(
    orgWork,
    dependencies.fieldKey,
    reading,
    work.memberId,
  );
  return { studentId: student.id, documentId: reading.documentId, extractionId };
}

/**
 * Builds the name comparer for the consistency run: names in different
 * scripts go to the model in batches for one student. A batch the model
 * declines, or that the gateway refuses, leaves its pairs for a person.
 *
 * @param ai - The gateway dependencies
 * @param studentId - The one student whose names are sent
 * @returns The comparer
 * @throws AppError from the gateway for anything but a declined batch
 */
export function modelNameComparer(ai: AiGatewayDeps, studentId: string): NameComparer {
  return async (pairs) => {
    const answers = new Map<
      CrossScriptPair,
      { relation: 'same_name' | 'different_name' | 'cannot_tell'; aiRunId: string }
    >();
    for (let start = 0; start < pairs.length; start += MAX_NAME_PAIRS_PER_CALL) {
      const batch = pairs.slice(start, start + MAX_NAME_PAIRS_PER_CALL);
      const { namePairs, numbered } = encodeNamePairs(
        batch.map((pair) => ({
          fieldKey: pair.fieldKeys[0] ?? 'full_name',
          a: { value: pair.a.name.value, script: pair.a.name.script },
          b: { value: pair.b.name.value, script: pair.b.name.script },
        })),
      );
      let result;
      try {
        // One call at a time: the budget is reserved per call, and a batch rarely exceeds one.
        result = await runAi(DOCUMENT_CONSISTENCY, { namePairs }, ai, { studentId });
      } catch (error) {
        if (error instanceof AiGatewayError && error.outcome === 'model_refused') continue;
        throw error;
      }
      if (!result.output.inputUsable) continue;
      for (const comparison of result.output.comparisons) {
        const index = numbered.findIndex((pair) => pair.pairId === comparison.pairId);
        const pair = batch[index];
        if (pair) answers.set(pair, { relation: comparison.relation, aiRunId: result.aiRunId });
      }
    }
    return answers;
  };
}
