import {
  pageOf,
  VisaCaseListItemSchema,
  VisaCaseSchema,
  VisaStageChangeSchema,
  VisaStagesSchema,
  type VisaStage,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  Reads for `/visa`, one visa case and a student's Visa tab. Changes, the
  audited reveals and the funds worksheet (whose read is audited too) are in
  visa-actions.ts.
*/

const VisaCasePageSchema = pageOf(VisaCaseListItemSchema);
const StageChangePageSchema = pageOf(VisaStageChangeSchema);

type Destination = 'AU';

export const visaKeys = {
  all: () => ['visa'] as const,
  stages: (destination: Destination) => [...visaKeys.all(), 'stages', destination] as const,
  board: () => [...visaKeys.all(), 'board'] as const,
  column: (stage: VisaStage) => [...visaKeys.board(), stage] as const,
  student: (studentId: string) => [...visaKeys.all(), 'student', studentId] as const,
  detail: (visaCaseId: string) => [...visaKeys.all(), 'detail', visaCaseId] as const,
  history: (visaCaseId: string) => [...visaKeys.all(), 'history', visaCaseId] as const,
};

/** The board's columns: stage names from the destination pack, with counts and the pack's review date. */
export function visaStagesQueryOptions(destination: Destination) {
  return queryOptions({
    queryKey: visaKeys.stages(destination),
    queryFn: ({ signal }) =>
      apiRequest(
        withQuery('/visa-cases/stages', { destinationCountry: destination }),
        VisaStagesSchema,
        { signal },
      ),
  });
}

/** One board column: the cases at one stage, newest first. */
export function visaColumnQueryOptions(stage: VisaStage) {
  return infiniteQueryOptions({
    queryKey: visaKeys.column(stage),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/visa-cases', { stage, cursor: pageParam }), VisaCasePageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** One student's visa cases, for the Visa tab. Usually one; a refused or withdrawn case stays listed. */
export function studentVisaCasesQueryOptions(studentId: string) {
  return infiniteQueryOptions({
    queryKey: visaKeys.student(studentId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/visa-cases', { studentId, cursor: pageParam }), VisaCasePageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** One case, with the stages this person may move it to and the lodge gates still closed. */
export function visaCaseQueryOptions(visaCaseId: string) {
  return queryOptions({
    queryKey: visaKeys.detail(visaCaseId),
    queryFn: ({ signal }) =>
      apiRequest(`/visa-cases/${segment(visaCaseId)}`, VisaCaseSchema, { signal }),
  });
}

export function visaHistoryQueryOptions(visaCaseId: string) {
  return infiniteQueryOptions({
    queryKey: visaKeys.history(visaCaseId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/visa-cases/${segment(visaCaseId)}/history`, { cursor: pageParam }),
        StageChangePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
