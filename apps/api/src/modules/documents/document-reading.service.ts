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
import { loadVisibleFile, type StaffFileWork } from './file-work';

/**
 * Asking a model to read a document (`docs/07-ai-system.md`, feature 1), and
 * to compare names across scripts (feature 2).
 *
 * NOT ROUTED YET. Every route that changes data runs its handler inside a
 * database transaction with Prisma's five-second limit, and a model reading a
 * passport takes longer. Serving this needs either a route that calls the
 * model outside the transaction (a reviewed change to platform/http/route.ts)
 * or a background job runner. The founder decides which; see the area 3 report.
 * Until then the gateway also refuses every call, because no student's
 * consent to AI processing is recorded yet (area 8).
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

async function loadCurrentFile(
  work: StaffFileWork,
  request: { studentId: string; documentId: string },
) {
  const student = await loadVisibleFile(work, request.studentId);
  const document = await work.db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: student.id,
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
  const item = await work.db.checklistItem.findFirst({
    where: { id: document.checklistItemId, studentId: student.id },
    select: { id: true, documentType: true },
  });
  if (!item) throw notFound('Document', { documentId: request.documentId });
  return { studentId: student.id, document, item };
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

/**
 * Asks a model to read the current file of one checklist item, and saves the
 * reading against that file with its AiRun: the fields as written, sealed,
 * and their confidence and evidence in clear. The earlier reading of the same
 * file stays, no longer current. Nothing about the student or the item changes.
 *
 * @throws AppError not_found outside scope; invalid_input for a type AI does not read;
 *   ai_unavailable (switched off, no consent, budget, provider down, a file type it cannot read);
 *   ai_output_rejected for an answer that does not fit
 */
export async function extractDocument(
  work: StaffFileWork,
  dependencies: DocumentReadingDependencies,
  request: { studentId: string; documentId: string },
): Promise<{ studentId: string; documentId: string; extractionId: string }> {
  const { studentId, document, item } = await loadCurrentFile(work, request);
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
    orgId: work.actor.orgId,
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
  const fields = result.output.fields.map((field) => toSummary(field, toReadValue(field)));
  await work.db.documentExtraction.updateMany({
    where: { documentId: document.id, current: true },
    data: { current: false },
  });
  const created = await work.db.documentExtraction.create({
    data: {
      orgId: work.actor.orgId,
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
      fields,
      valuesSealed: sealReadValues(dependencies.fieldKey, work.actor.orgId, values),
      requestedByMemberId: work.memberId,
      current: true,
    },
    select: { id: true },
  });
  return { studentId, documentId: document.id, extractionId: created.id };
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
