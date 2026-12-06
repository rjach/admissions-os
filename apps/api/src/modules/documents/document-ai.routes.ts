import {
  ConsistencyRunResultSchema,
  DocumentAiViewSchema,
  ExtractionParamsSchema,
  FileAiViewSchema,
  FindingChangeResultSchema,
  FindingDecisionBodySchema,
  FindingParamsSchema,
  FindingSchema,
  FindingsQuerySchema,
  pageOf,
  RevealedExtractionSchema,
  RevealedFindingSchema,
  StudentDocumentParamsSchema,
  StudentParamsSchema,
} from '@aos/shared';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import {
  decideFinding,
  listFindings,
  readDocumentAi,
  readFileAi,
  revealExtraction,
  revealFinding,
  runConsistency,
} from './document-ai.service';
import { staffFileWork, type DocumentDependencies } from './documents.routes';

const studentResource = (result: { studentId: string }) => ({
  type: 'student',
  id: result.studentId,
});
const findingResource = (result: { findingId: string }) => ({
  type: 'document_finding',
  id: result.findingId,
});
const extractionResource = (result: { extractionId: string }) => ({
  type: 'document_extraction',
  id: result.extractionId,
});

/**
 * AI reading and consistency findings on the review screen (Release 1, area 3).
 * Reads are masked; values are revealed one record at a time, audited.
 *
 * Not here: the route that asks a model to read a document. It waits for a
 * founder decision on calling a model outside the request transaction (see
 * document-reading.service.ts).
 *
 * @param dependencies - The field key and clock
 * @returns The routes, for documentRoutes
 */
export function documentAiRoutes(
  dependencies: Pick<DocumentDependencies, 'fieldKey' | 'clock'>,
): RegisteredRoute[] {
  const { clock, fieldKey } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/document-ai',
      action: 'document_ai.read',
      input: { params: StudentParamsSchema },
      output: FileAiViewSchema,
      handler: async (context) =>
        readFileAi(await staffFileWork(context, clock), context.params.studentId),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/documents/:documentId/ai',
      action: 'document_ai.read',
      input: { params: StudentDocumentParamsSchema },
      output: DocumentAiViewSchema,
      handler: async (context) =>
        readDocumentAi(await staffFileWork(context, clock), context.params),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/findings',
      action: 'document_ai.read',
      input: { params: StudentParamsSchema, query: FindingsQuerySchema },
      output: pageOf(FindingSchema),
      handler: async (context) =>
        listFindings(await staffFileWork(context, clock), {
          studentId: context.params.studentId,
          query: context.query,
        }),
    }),
    tenantRoute({
      // POST, so each read of sensitive values runs in a transaction with its audit event.
      method: 'POST',
      url: '/students/:studentId/extractions/:extractionId/reveal',
      action: 'document_ai.reveal',
      input: { params: ExtractionParamsSchema },
      output: RevealedExtractionSchema,
      audit: { action: 'extraction.reveal', resource: extractionResource },
      handler: async (context) =>
        revealExtraction(await staffFileWork(context, clock), { fieldKey }, context.params),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/findings/:findingId/reveal',
      action: 'document_ai.reveal',
      input: { params: FindingParamsSchema },
      output: RevealedFindingSchema,
      audit: { action: 'finding.reveal', resource: findingResource },
      handler: async (context) =>
        revealFinding(await staffFileWork(context, clock), { fieldKey }, context.params),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/findings/:findingId/decision',
      action: 'finding.decide',
      input: { params: FindingParamsSchema, body: FindingDecisionBodySchema },
      output: FindingChangeResultSchema,
      audit: { action: 'finding.decide', resource: findingResource },
      handler: async (context) =>
        decideFinding(await staffFileWork(context, clock), {
          ...context.params,
          outcome: context.body.outcome,
          reason: context.body.reason,
        }),
    }),
    tenantRoute({
      // Code only: compares readings already saved. Calls no model, so it fits the transaction.
      method: 'POST',
      url: '/students/:studentId/consistency-checks',
      action: 'document_ai.run',
      input: { params: StudentParamsSchema },
      output: ConsistencyRunResultSchema,
      audit: { action: 'consistency.run', resource: studentResource },
      handler: async (context) =>
        runConsistency(await staffFileWork(context, clock), { fieldKey }, context.params.studentId),
    }),
  ];
}
