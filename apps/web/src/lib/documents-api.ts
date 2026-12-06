import {
  ChecklistSchema,
  DocumentVersionSchema,
  pageOf,
  ReviewQueueFileSchema,
  type ReviewQueueQuery,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  Reads for the documents area: a student's checklist, the versions of one
  item, and the review queue. The changes are in documents-actions.ts, so
  route loaders that import these do not carry them into the first download.
*/

const VersionPageSchema = pageOf(DocumentVersionSchema);
const ReviewQueuePageSchema = pageOf(ReviewQueueFileSchema);

/** Filters on the review queue. IDs and codes only, so they may sit in the address. */
export type ReviewQueueFilters = Omit<ReviewQueueQuery, 'cursor' | 'limit'>;

export const documentKeys = {
  all: () => ['documents'] as const,
  /** Everything about one student's file: the checklist and every item's versions. */
  file: (studentId: string) => [...documentKeys.all(), 'file', studentId] as const,
  checklist: (studentId: string) => [...documentKeys.file(studentId), 'checklist'] as const,
  versions: (studentId: string, itemId: string) =>
    [...documentKeys.file(studentId), 'versions', itemId] as const,
  queues: () => [...documentKeys.all(), 'queue'] as const,
  queue: (filters: ReviewQueueFilters) => [...documentKeys.queues(), filters] as const,
};

export function checklistQueryOptions(studentId: string) {
  return queryOptions({
    queryKey: documentKeys.checklist(studentId),
    queryFn: ({ signal }) =>
      apiRequest(`/students/${segment(studentId)}/checklist`, ChecklistSchema, { signal }),
  });
}

/** Every file uploaded for one checklist item, newest first, including refused and replaced ones. */
export function itemVersionsQueryOptions(studentId: string, itemId: string) {
  return infiniteQueryOptions({
    queryKey: documentKeys.versions(studentId, itemId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/students/${segment(studentId)}/checklist/items/${segment(itemId)}/documents`, {
          cursor: pageParam,
        }),
        VersionPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** Files waiting for a reviewer or for file approval, longest wait first. */
export function reviewQueueQueryOptions(filters: ReviewQueueFilters) {
  return infiniteQueryOptions({
    queryKey: documentKeys.queue(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery('/review/files', { ...filters, cursor: pageParam }),
        ReviewQueuePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
