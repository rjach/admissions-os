import { AgreementListItemSchema, AgreementSchema, pageOf } from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/* Reads for `/students/[id]/agreement`. The changes are in agreements-actions.ts. */

const AgreementPageSchema = pageOf(AgreementListItemSchema);

export const agreementKeys = {
  all: () => ['agreements'] as const,
  student: (studentId: string) => [...agreementKeys.all(), studentId] as const,
  list: (studentId: string) => [...agreementKeys.student(studentId), 'list'] as const,
  detail: (studentId: string, agreementId: string) =>
    [...agreementKeys.student(studentId), 'detail', agreementId] as const,
};

/** A student's agreements, newest first, including replaced ones. */
export function agreementListQueryOptions(studentId: string) {
  return infiniteQueryOptions({
    queryKey: agreementKeys.list(studentId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/students/${segment(studentId)}/agreements`, { cursor: pageParam }),
        AgreementPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** One agreement with its text and signed copy. */
export function agreementQueryOptions(studentId: string, agreementId: string) {
  return queryOptions({
    queryKey: agreementKeys.detail(studentId, agreementId),
    queryFn: ({ signal }) =>
      apiRequest(
        `/students/${segment(studentId)}/agreements/${segment(agreementId)}`,
        AgreementSchema,
        { signal },
      ),
  });
}
