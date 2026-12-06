import { FileAiViewSchema, FindingSchema, pageOf, type FindingStatus } from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { documentKeys } from './documents-api';
import { segment, withQuery } from './query-string';

/*
  Reads for AI document reading and findings (Release 1, area 3). Masked:
  fields, confidence and evidence, never values. Values come only from the
  audited reveals in document-ai-actions.ts, and live only in the mutation
  that asked for them, never in this cache.

  The keys sit under the student's file, so a change anywhere in the file
  (an upload, a review decision) refreshes them with the checklist.
*/

const FindingPageSchema = pageOf(FindingSchema);

/** Which findings to list. Codes and IDs only, so they may sit in a key. */
export interface FindingFilters {
  documentId?: string;
  status?: FindingStatus;
}

export const documentAiKeys = {
  all: (studentId: string) => [...documentKeys.file(studentId), 'ai'] as const,
  file: (studentId: string) => [...documentAiKeys.all(studentId), 'view'] as const,
  findings: (studentId: string, filters: FindingFilters) =>
    [...documentAiKeys.all(studentId), 'findings', filters] as const,
};

/** Every current document of the file with its latest reading, and whether AI reading is on. */
export function fileAiQueryOptions(studentId: string) {
  return queryOptions({
    queryKey: documentAiKeys.file(studentId),
    queryFn: ({ signal }) =>
      apiRequest(`/students/${segment(studentId)}/document-ai`, FileAiViewSchema, { signal }),
  });
}

/** The findings of the file, or of one document, newest first. */
export function findingsQueryOptions(studentId: string, filters: FindingFilters) {
  return infiniteQueryOptions({
    queryKey: documentAiKeys.findings(studentId, filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/students/${segment(studentId)}/findings`, { ...filters, cursor: pageParam }),
        FindingPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
