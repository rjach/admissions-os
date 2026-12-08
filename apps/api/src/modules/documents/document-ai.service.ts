import {
  EXTRACTION_FIELD_KEYS,
  FINDING_CHECKS,
  FINDINGS_DISCLAIMER_EN,
  isReadableDocumentType,
  type ConsistencyRunResult,
  type DocumentAiView,
  type ExtractionFieldKey,
  type FileAiView,
  type Finding,
  type FindingCheck,
  type FindingDecision,
  type FindingsQuery,
  type FindingStatus,
  type RevealedExtraction,
  type RevealedFinding,
} from '@aos/shared';
import { type AiGatewayDeps } from '../ai';
import { AppError, notFound } from '../../platform/errors';
import { type FieldKey } from '../../platform/field-encryption';
import { loadMemberNames, memberRef } from '../members';
import { assertIdCursor } from '../students';
import {
  checkConsistency,
  crossScriptFinding,
  dedupeKeyOf,
  normalisedAdDate,
  observationOf,
  type CrossScriptPair,
  type FindingDraft,
  type ReadingForCheck,
} from './consistency';
import {
  EXTRACTION_SUMMARY_FIELDS,
  openFindingValues,
  openReadValues,
  sealFindingValues,
  StoredFieldSummarySchema,
  toExtractionSummary,
} from './document-ai-records';
import { aiReadingStatus, readingJobsOf, readingJobView } from './reading-requests.service';
import {
  assertPermittedWording,
  changedMeanwhile,
  loadVisibleFile,
  type FileWork,
  type StaffFileWork,
} from './file-work';

/**
 * The review side of AI document reading (`docs/03-workflows.md`, step 4):
 * what was read from each document and the findings on the file, masked;
 * audited reveals of the values; a named person's decision on each finding;
 * and the code-only consistency run.
 *
 * The run that asks a model to read a document is in document-reading.service.ts.
 */

export interface DocumentAiDependencies {
  fieldKey: FieldKey;
}

const DECIDED_OR_OPEN: readonly FindingStatus[] = [
  'open',
  'resolved',
  'accepted',
  'document_requested',
];

interface CurrentDocument {
  documentId: string;
  checklistItemId: string;
  documentType: string;
  nameEn: string;
}

/** The current document of each checklist item. Bounded: one item per document type. */
async function currentDocuments(work: FileWork, studentId: string): Promise<CurrentDocument[]> {
  const items = await work.db.checklistItem.findMany({
    where: { studentId },
    orderBy: { id: 'asc' },
    select: { id: true, documentType: true, nameEn: true, currentDocumentId: true },
  });
  return items.flatMap((item) =>
    item.currentDocumentId === null
      ? []
      : [
          {
            documentId: item.currentDocumentId,
            checklistItemId: item.id,
            documentType: item.documentType,
            nameEn: item.nameEn,
          },
        ],
  );
}

/**
 * A checked document of one of the student's checklist items, current or
 * replaced. Anything else, or another organisation's, is "not found".
 *
 * @throws AppError not_found
 */
async function loadChecklistDocument(
  work: StaffFileWork,
  request: { studentId: string; documentId: string },
) {
  const student = await loadVisibleFile(work, request.studentId);
  const document = await work.db.document.findFirst({
    where: {
      id: request.documentId,
      studentId: student.id,
      purpose: 'checklist',
      status: { in: ['current', 'superseded'] },
    },
    select: { id: true, checklistItemId: true },
  });
  if (!document?.checklistItemId) throw notFound('Document', { documentId: request.documentId });
  const item = await work.db.checklistItem.findFirst({
    where: { id: document.checklistItemId, studentId: student.id },
    select: { id: true, documentType: true, nameEn: true },
  });
  if (!item) throw notFound('Document', { documentId: request.documentId });
  return { studentId: student.id, documentId: document.id, item };
}

/**
 * The latest reading of one document, masked: fields, confidence and
 * evidence, never values.
 *
 * @throws AppError not_found outside scope or for a document that is not a checked checklist file
 */
export async function readDocumentAi(
  work: StaffFileWork,
  request: { studentId: string; documentId: string },
): Promise<DocumentAiView> {
  const { studentId, documentId, item } = await loadChecklistDocument(work, request);
  const readingJob = await readingJobsOf(work.db, [documentId]);
  const row = await work.db.documentExtraction.findFirst({
    where: { documentId },
    orderBy: { id: 'desc' },
    select: EXTRACTION_SUMMARY_FIELDS,
  });
  const names = await loadMemberNames(work.db, [row?.requestedByMemberId ?? null]);
  return {
    studentId,
    documentId,
    documentType: item.documentType,
    readable: isReadableDocumentType(item.documentType),
    extraction: row ? toExtractionSummary(row, names) : null,
    reading: readingJobView(readingJob.get(documentId)),
  };
}

/**
 * Every current document of the file with its latest reading, masked, and
 * how many findings are open.
 *
 * @throws AppError not_found outside scope
 */
export async function readFileAi(
  work: StaffFileWork,
  dependencies: { ai?: AiGatewayDeps | undefined },
  studentId: string,
): Promise<FileAiView> {
  const student = await loadVisibleFile(work, studentId);
  const documents = await currentDocuments(work, student.id);
  const readingJobs = await readingJobsOf(
    work.db,
    documents.map((document) => document.documentId),
  );
  const rows = await work.db.documentExtraction.findMany({
    where: {
      studentId: student.id,
      current: true,
      documentId: { in: documents.map((document) => document.documentId) },
    },
    select: EXTRACTION_SUMMARY_FIELDS,
  });
  const names = await loadMemberNames(
    work.db,
    rows.map((row) => row.requestedByMemberId),
  );
  const byDocument = new Map(rows.map((row) => [row.documentId, row]));
  const openFindingCount = await work.db.documentFinding.count({
    where: { studentId: student.id, status: 'open' },
  });
  return {
    studentId: student.id,
    aiReading: await aiReadingStatus(dependencies.ai, student.id),
    documents: documents.map((document) => {
      const row = byDocument.get(document.documentId);
      return {
        ...document,
        readable: isReadableDocumentType(document.documentType),
        extraction: row ? toExtractionSummary(row, names) : null,
        reading: readingJobView(readingJobs.get(document.documentId)),
      };
    }),
    openFindingCount,
    disclaimerEn: FINDINGS_DISCLAIMER_EN,
  };
}

/**
 * The values of one reading in clear. The route writes `extraction.reveal`
 * in the same transaction.
 *
 * @throws AppError not_found outside scope or for another student's reading
 */
export async function revealExtraction(
  work: StaffFileWork,
  dependencies: DocumentAiDependencies,
  request: { studentId: string; extractionId: string },
): Promise<RevealedExtraction> {
  const student = await loadVisibleFile(work, request.studentId);
  const row = await work.db.documentExtraction.findFirst({
    where: { id: request.extractionId, studentId: student.id },
    select: { id: true, valuesSealed: true },
  });
  if (!row) throw notFound('Reading', { extractionId: request.extractionId });
  const values = openReadValues(dependencies.fieldKey, work.actor.orgId, row.valuesSealed);
  return {
    studentId: student.id,
    extractionId: row.id,
    aiProduced: true,
    values: values.map((value) => ({
      key: value.key,
      valueAsWritten: value.valueAsWritten,
      script: value.script,
      date: value.date ? { ...value.date, normalisedAd: normalisedAdDate(value.date) } : null,
    })),
  };
}

const FINDING_FIELDS = {
  id: true,
  studentId: true,
  checkCode: true,
  source: true,
  severity: true,
  fieldPaths: true,
  documentIds: true,
  status: true,
  resolutionNote: true,
  resolvedByMemberId: true,
  resolvedAt: true,
  createdAt: true,
} as const;

const KNOWN_CHECKS: ReadonlySet<string> = new Set(FINDING_CHECKS);
const KNOWN_FIELDS: ReadonlySet<string> = new Set(EXTRACTION_FIELD_KEYS);

function asCheck(code: string): FindingCheck {
  if (!KNOWN_CHECKS.has(code)) throw new Error(`Unknown finding check ${code}`);
  return code as FindingCheck;
}

function asFieldKeys(paths: readonly string[]): ExtractionFieldKey[] {
  return paths.filter((path) => KNOWN_FIELDS.has(path)) as ExtractionFieldKey[];
}

/**
 * The findings of one file, newest first, without values.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listFindings(
  work: StaffFileWork,
  request: { studentId: string; query: FindingsQuery },
): Promise<{ items: Finding[]; nextCursor: string | null }> {
  const { query } = request;
  assertIdCursor(query.cursor);
  const student = await loadVisibleFile(work, request.studentId);
  const rows = await work.db.documentFinding.findMany({
    where: {
      studentId: student.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.documentId ? { documentIds: { has: query.documentId } } : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: FINDING_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const documentIds = [...new Set(pageRows.flatMap((row) => row.documentIds))];
  const documents = await work.db.document.findMany({
    where: { id: { in: documentIds }, studentId: student.id, purpose: 'checklist' },
    select: { id: true, checklistItemId: true },
  });
  const itemIds = documents.flatMap((document) =>
    document.checklistItemId ? [document.checklistItemId] : [],
  );
  const items = await work.db.checklistItem.findMany({
    where: { id: { in: itemIds }, studentId: student.id },
    select: { id: true, documentType: true, nameEn: true },
  });
  const itemById = new Map(items.map((item) => [item.id, item]));
  const itemOfDocument = new Map(
    documents.map((document) => [document.id, itemById.get(document.checklistItemId ?? '')]),
  );
  const names = await loadMemberNames(
    work.db,
    pageRows.map((row) => row.resolvedByMemberId),
  );
  return {
    items: pageRows.map((row) => {
      const fieldKeys = asFieldKeys(row.fieldPaths);
      const checkCode = asCheck(row.checkCode);
      const linked = row.documentIds.map((documentId) => ({
        documentId,
        item: itemOfDocument.get(documentId),
      }));
      return {
        id: row.id,
        studentId: row.studentId,
        checkCode,
        source: row.source,
        // Every finding compares values a model read; `source` says whether a model compared them.
        aiProduced: true,
        severity: row.severity,
        fieldKeys,
        documents: linked.map((entry) => ({
          documentId: entry.documentId,
          documentType: entry.item?.documentType ?? 'unknown',
        })),
        observationEn: observationOf({
          checkCode,
          fieldKeys,
          documentNames: linked.map((entry) => entry.item?.nameEn ?? 'Document'),
        }),
        status: row.status,
        resolutionNote: row.resolutionNote,
        decidedBy: memberRef(names, row.resolvedByMemberId),
        decidedAt: row.resolvedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
    }),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * The compared values of one finding in clear. The route writes `finding.reveal`.
 *
 * @throws AppError not_found outside scope or for another student's finding
 */
export async function revealFinding(
  work: StaffFileWork,
  dependencies: DocumentAiDependencies,
  request: { studentId: string; findingId: string },
): Promise<RevealedFinding> {
  const student = await loadVisibleFile(work, request.studentId);
  const row = await work.db.documentFinding.findFirst({
    where: { id: request.findingId, studentId: student.id },
    select: { id: true, valuesSealed: true },
  });
  if (!row) throw notFound('Finding', { findingId: request.findingId });
  const values =
    row.valuesSealed === null
      ? []
      : openFindingValues(dependencies.fieldKey, work.actor.orgId, row.valuesSealed);
  return { studentId: student.id, findingId: row.id, values };
}

/**
 * A named person's decision on an open finding: resolved with a note,
 * accepted as a genuine variation with the proof named, or a corrected
 * document requested. Decisions are final; a new run raises a new finding if
 * the documents change. The route writes `finding.decide`.
 *
 * @throws AppError not_found outside scope; conflict when already decided or changed meanwhile;
 *   invalid_input for forbidden wording
 */
export async function decideFinding(
  work: StaffFileWork,
  request: { studentId: string; findingId: string; outcome: FindingDecision; reason: string },
): Promise<{ studentId: string; findingId: string; status: FindingStatus }> {
  assertPermittedWording(request.reason, 'body.reason');
  const student = await loadVisibleFile(work, request.studentId);
  const finding = await work.db.documentFinding.findFirst({
    where: { id: request.findingId, studentId: student.id },
    select: { id: true, status: true },
  });
  if (!finding) throw notFound('Finding', { findingId: request.findingId });
  if (finding.status !== 'open') {
    throw new AppError('conflict', 'This finding is already decided', {
      logContext: { findingId: finding.id, status: finding.status },
    });
  }
  const updated = await work.db.documentFinding.updateMany({
    where: { id: finding.id, status: 'open' },
    data: {
      status: request.outcome,
      resolutionNote: request.reason,
      resolvedByMemberId: work.memberId,
      resolvedAt: work.now,
    },
  });
  if (updated.count === 0) throw changedMeanwhile('finding', finding.id);
  return { studentId: student.id, findingId: finding.id, status: request.outcome };
}

/** Asks a model about names in different scripts. Absent until the model run is approved. */
export type NameComparer = (
  pairs: readonly CrossScriptPair[],
) => Promise<
  ReadonlyMap<
    CrossScriptPair,
    { relation: 'same_name' | 'different_name' | 'cannot_tell'; aiRunId: string }
  >
>;

export interface ConsistencyDependencies extends DocumentAiDependencies {
  compareNames?: NameComparer;
}

async function loadReadingsForCheck(
  work: FileWork,
  dependencies: DocumentAiDependencies,
  studentId: string,
  documentIds: readonly string[],
): Promise<ReadingForCheck[]> {
  const rows = await work.db.documentExtraction.findMany({
    where: { studentId, current: true, documentId: { in: [...documentIds] } },
    orderBy: { documentId: 'asc' },
    select: {
      id: true,
      documentId: true,
      checklistItemId: true,
      documentType: true,
      readability: true,
      instructionsFound: true,
      fields: true,
      valuesSealed: true,
    },
  });
  return rows.map((row) => ({
    extractionId: row.id,
    documentId: row.documentId,
    checklistItemId: row.checklistItemId,
    documentType: row.documentType,
    readability: row.readability,
    instructionsFound: row.instructionsFound,
    fields: row.fields.map((field) => StoredFieldSummarySchema.parse(field)),
    values: openReadValues(dependencies.fieldKey, work.auditActor.orgId, row.valuesSealed),
  }));
}

async function crossScriptDrafts(
  pairs: readonly CrossScriptPair[],
  compareNames: NameComparer | undefined,
): Promise<FindingDraft[]> {
  const answers = compareNames && pairs.length > 0 ? await compareNames(pairs) : undefined;
  return pairs.flatMap((pair) => {
    const draft = crossScriptFinding(pair, answers?.get(pair));
    return draft ? [draft] : [];
  });
}

/** Open findings that no longer hold: a document was replaced, or the check no longer raises them. */
function findingsToOutdate(
  existing: readonly {
    id: string;
    status: FindingStatus;
    source: 'rule' | 'model';
    dedupeKey: string | null;
    documentIds: string[];
  }[],
  context: {
    currentDocumentIds: ReadonlySet<string>;
    produced: ReadonlySet<string>;
    modelRan: boolean;
  },
): string[] {
  return existing
    .filter((finding) => finding.status === 'open')
    .filter((finding) => {
      const namesOldDocument = finding.documentIds.some(
        (documentId) => !context.currentDocumentIds.has(documentId),
      );
      if (namesOldDocument) return true;
      // A model finding stands until the model runs again: a code-only run cannot judge it.
      if (finding.source === 'model' && !context.modelRan) return false;
      return finding.dedupeKey === null || !context.produced.has(finding.dedupeKey);
    })
    .map((finding) => finding.id);
}

/** What a comparison found, before anything is written. */
export interface PreparedComparison {
  studentId: string;
  currentDocumentIds: readonly string[];
  readingsCompared: number;
  drafts: readonly FindingDraft[];
  /** Whether names in different scripts went to the model. */
  modelRan: boolean;
}

/**
 * Compares the latest reading of every current document of one student.
 * Code compares every value it can; names in different scripts go to the
 * model when `compareNames` is given, and to a person otherwise. Writes
 * nothing, so a model call here never holds a transaction open.
 *
 * @param work - The tenant client and the organisation; the student is already in the caller's scope
 * @param dependencies - The field key and, optionally, the model name comparer
 * @param studentId - The student
 */
export async function prepareComparison(
  work: FileWork,
  dependencies: ConsistencyDependencies,
  studentId: string,
): Promise<PreparedComparison> {
  const documents = await currentDocuments(work, studentId);
  const currentDocumentIds = documents.map((document) => document.documentId);
  const readings = await loadReadingsForCheck(work, dependencies, studentId, currentDocumentIds);
  const result = checkConsistency(readings);
  const drafts = [
    ...result.findings,
    ...(await crossScriptDrafts(result.crossScriptPairs, dependencies.compareNames)),
  ];
  return {
    studentId,
    currentDocumentIds,
    readingsCompared: readings.length,
    drafts,
    modelRan: dependencies.compareNames !== undefined,
  };
}

/**
 * Records what a comparison found. A finding already raised (open or decided)
 * is not raised again; an open finding that no longer holds is marked
 * outdated. Reads the existing findings again here, inside the transaction,
 * so a decision made during the comparison is respected.
 *
 * @param work - The transaction and the organisation
 * @param dependencies - The field key
 * @param prepared - From `prepareComparison`
 */
export async function recordComparison(
  work: FileWork,
  dependencies: DocumentAiDependencies,
  prepared: PreparedComparison,
): Promise<ConsistencyRunResult> {
  const { db } = work;
  const orgId = work.auditActor.orgId;
  const produced = new Map(prepared.drafts.map((draft) => [dedupeKeyOf(draft), draft]));
  const existing = await db.documentFinding.findMany({
    where: { studentId: prepared.studentId, status: { in: [...DECIDED_OR_OPEN] } },
    select: { id: true, status: true, source: true, dedupeKey: true, documentIds: true },
  });
  const known = new Set(
    existing.flatMap((finding) => (finding.dedupeKey ? [finding.dedupeKey] : [])),
  );
  const fresh = [...produced.entries()].filter(([key]) => !known.has(key));

  if (fresh.length > 0) {
    await db.documentFinding.createMany({
      data: fresh.map(([dedupeKey, draft]) => ({
        orgId,
        studentId: prepared.studentId,
        checklistItemId: draft.readings[0]?.checklistItemId ?? null,
        documentIds: draft.readings.map((reading) => reading.documentId),
        extractionIds: draft.readings.map((reading) => reading.extractionId),
        checkCode: draft.checkCode,
        source: draft.source,
        severity: draft.severity,
        fieldPaths: draft.fieldKeys,
        dedupeKey,
        valuesSealed:
          draft.values.length > 0
            ? sealFindingValues(dependencies.fieldKey, orgId, draft.values)
            : null,
        aiRunId: draft.aiRunId,
      })),
    });
  }

  const outdated = findingsToOutdate(existing, {
    currentDocumentIds: new Set(prepared.currentDocumentIds),
    produced: new Set(produced.keys()),
    modelRan: prepared.modelRan,
  });
  if (outdated.length > 0) {
    await db.documentFinding.updateMany({
      where: { id: { in: outdated }, status: 'open' },
      data: { status: 'outdated' },
    });
  }

  return {
    studentId: prepared.studentId,
    extractionsCompared: prepared.readingsCompared,
    findingsOpened: fresh.length,
    findingsOutdated: outdated.length,
  };
}

/**
 * Compares and records in one go, for the route: code only, so it fits the
 * request's transaction. The route writes `consistency.run`.
 *
 * @throws AppError not_found outside scope
 */
export async function runConsistency(
  work: StaffFileWork,
  dependencies: ConsistencyDependencies,
  studentId: string,
): Promise<ConsistencyRunResult> {
  const student = await loadVisibleFile(work, studentId);
  const prepared = await prepareComparison(work, dependencies, student.id);
  return recordComparison(work, dependencies, prepared);
}
