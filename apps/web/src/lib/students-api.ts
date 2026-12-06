import {
  DEFAULT_PAGE_SIZE,
  pageOf,
  StudentListItemSchema,
  StudentSchema,
  TimelineEntrySchema,
  type StudentListQuery,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

const StudentPageSchema = pageOf(StudentListItemSchema);
const TimelinePageSchema = pageOf(TimelineEntrySchema);

/** Filters on the students screen. IDs and codes only, so they may sit in the address. */
export type StudentFilters = Omit<StudentListQuery, 'cursor' | 'limit'>;

export const studentKeys = {
  all: () => ['students'] as const,
  lists: () => [...studentKeys.all(), 'list'] as const,
  list: (filters: StudentFilters) => [...studentKeys.lists(), filters] as const,
  /** Search results live under lists too, so a change to a student refreshes both. */
  search: (filters: StudentFilters, text: string) =>
    [...studentKeys.lists(), 'search', filters, text] as const,
  detail: (studentId: string) => [...studentKeys.all(), 'detail', studentId] as const,
  timeline: (studentId: string) => [...studentKeys.all(), 'timeline', studentId] as const,
};

export function studentListQueryOptions(filters: StudentFilters) {
  return infiniteQueryOptions({
    queryKey: studentKeys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/students', { ...filters, cursor: pageParam }), StudentPageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/**
 * A search by name, phone or email. The text is personal data, so it goes in
 * the body of a POST and never in the address (the API audits each search).
 */
export function studentSearchQueryOptions(filters: StudentFilters, text: string) {
  return infiniteQueryOptions({
    queryKey: studentKeys.search(filters, text),
    queryFn: ({ pageParam, signal }) =>
      apiRequest('/students/search', StudentPageSchema, {
        method: 'POST',
        body: {
          ...filters,
          text,
          limit: DEFAULT_PAGE_SIZE,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function studentQueryOptions(studentId: string) {
  return queryOptions({
    queryKey: studentKeys.detail(studentId),
    queryFn: ({ signal }) =>
      apiRequest(`/students/${segment(studentId)}`, StudentSchema, { signal }),
  });
}

export function studentTimelineQueryOptions(studentId: string) {
  return infiniteQueryOptions({
    queryKey: studentKeys.timeline(studentId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/students/${segment(studentId)}/timeline`, { cursor: pageParam }),
        TimelinePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
