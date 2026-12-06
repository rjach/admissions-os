import {
  ApplicationListItemSchema,
  ApplicationPackSchema,
  ApplicationSchema,
  ApplicationStageChangeSchema,
  ApplicationStagesSchema,
  pageOf,
  type ApplicationBoardQuery,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/* Reads for `/applications` and a student's Applications tab. Changes are in applications-actions.ts. */

const ApplicationPageSchema = pageOf(ApplicationListItemSchema);
const StageChangePageSchema = pageOf(ApplicationStageChangeSchema);

/** Board filters. IDs and codes only, so they may sit in the address. */
export type BoardFilters = Omit<ApplicationBoardQuery, 'cursor' | 'limit' | 'stage'>;
type Stage = NonNullable<ApplicationBoardQuery['stage']>;
type Destination = 'AU';

export const applicationKeys = {
  all: () => ['applications'] as const,
  stages: (destination: Destination) => [...applicationKeys.all(), 'stages', destination] as const,
  board: () => [...applicationKeys.all(), 'board'] as const,
  column: (stage: Stage, filters: BoardFilters) =>
    [...applicationKeys.board(), stage, filters] as const,
  student: (studentId: string) => [...applicationKeys.all(), 'student', studentId] as const,
  detail: (applicationId: string) => [...applicationKeys.all(), 'detail', applicationId] as const,
  history: (applicationId: string) => [...applicationKeys.all(), 'history', applicationId] as const,
  pack: (applicationId: string) => [...applicationKeys.all(), 'pack', applicationId] as const,
};

/** The board's columns: stage names from the destination pack, with counts and the pack's review date. */
export function applicationStagesQueryOptions(destination: Destination) {
  return queryOptions({
    queryKey: applicationKeys.stages(destination),
    queryFn: ({ signal }) =>
      apiRequest(
        withQuery('/applications/stages', { destinationCountry: destination }),
        ApplicationStagesSchema,
        { signal },
      ),
  });
}

/** One board column: the applications at one stage, newest first. */
export function boardColumnQueryOptions(stage: Stage, filters: BoardFilters) {
  return infiniteQueryOptions({
    queryKey: applicationKeys.column(stage, filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery('/applications', { stage, ...filters, cursor: pageParam }),
        ApplicationPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function studentApplicationsQueryOptions(studentId: string) {
  return infiniteQueryOptions({
    queryKey: applicationKeys.student(studentId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/students/${segment(studentId)}/applications`, { cursor: pageParam }),
        ApplicationPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** One application, with the stages this person may move it to and the provider gates closed today. */
export function applicationQueryOptions(applicationId: string) {
  return queryOptions({
    queryKey: applicationKeys.detail(applicationId),
    queryFn: ({ signal }) =>
      apiRequest(`/applications/${segment(applicationId)}`, ApplicationSchema, { signal }),
  });
}

export function applicationHistoryQueryOptions(applicationId: string) {
  return infiniteQueryOptions({
    queryKey: applicationKeys.history(applicationId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/applications/${segment(applicationId)}/history`, { cursor: pageParam }),
        StageChangePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** The pack a person copies into the provider's portal. Sensitive values come back masked. */
export function applicationPackQueryOptions(applicationId: string) {
  return queryOptions({
    queryKey: applicationKeys.pack(applicationId),
    queryFn: ({ signal }) =>
      apiRequest(`/applications/${segment(applicationId)}/pack`, ApplicationPackSchema, {
        signal,
      }),
  });
}
