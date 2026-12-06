import {
  ConsistencyRunResultSchema,
  FindingChangeResultSchema,
  RevealedExtractionSchema,
  RevealedFindingSchema,
  type FindingDecision,
} from '@aos/shared';
import * as z from 'zod/mini';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes and audited reads for AI document reading and findings. A reveal is
  a POST because the API writes an audit event for each one.
*/

const NO_INPUT = {};

/**
 * The answer to "read this document". The route is being built as a
 * background job, so only the acceptance is checked here; the reading itself
 * arrives later through the file's AI view.
 */
const ReadingRequestResultSchema = z.looseObject({});

function studentPath(studentId: string): string {
  return `/students/${segment(studentId)}`;
}

/**
 * The values of one reading, exactly as written on the document. Audited.
 * Keep the answer only in the mutation that asked; never cache or store it.
 */
export function revealExtraction(studentId: string, extractionId: string) {
  return apiRequest(
    `${studentPath(studentId)}/extractions/${segment(extractionId)}/reveal`,
    RevealedExtractionSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** The values a finding compared, one per document. Audited, as above. */
export function revealFinding(studentId: string, findingId: string) {
  return apiRequest(
    `${studentPath(studentId)}/findings/${segment(findingId)}/reveal`,
    RevealedFindingSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** A named person's decision on an open finding, with the reason kept beside it. */
export function decideFinding(
  studentId: string,
  findingId: string,
  decision: { outcome: FindingDecision; reason: string },
) {
  return apiRequest(
    `${studentPath(studentId)}/findings/${segment(findingId)}/decision`,
    FindingChangeResultSchema,
    { method: 'POST', body: decision },
  );
}

/** Compares the latest reading of every current document. Code only; calls no model. */
export function runConsistencyCheck(studentId: string) {
  return apiRequest(`${studentPath(studentId)}/consistency-checks`, ConsistencyRunResultSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Asks AI to read one document. The reading is queued and appears when it is done. */
export function requestDocumentReading(studentId: string, documentId: string) {
  return apiRequest(
    `${studentPath(studentId)}/documents/${segment(documentId)}/read`,
    ReadingRequestResultSchema,
    { method: 'POST', body: NO_INPUT },
  );
}
