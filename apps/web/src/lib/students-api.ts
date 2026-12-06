import {
  DEFAULT_PAGE_SIZE,
  NoteChangeResultSchema,
  pageOf,
  RevealedStudentFieldSchema,
  SENSITIVE_STUDENT_FIELDS,
  StudentChangeResultSchema,
  StudentListItemSchema,
  StudentSchema,
  TimelineEntrySchema,
  type AssignStudentBody,
  type CreateNoteBody,
  type CreateStudentBody,
  type SensitiveStudentField,
  type StudentListQuery,
  type StudentStage,
  type UpdateStudentProfileBody,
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

export function createStudent(body: CreateStudentBody) {
  return apiRequest('/students', StudentChangeResultSchema, { method: 'POST', body });
}

export function updateStudentProfile(studentId: string, body: UpdateStudentProfileBody) {
  return apiRequest(`/students/${segment(studentId)}`, StudentChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

export function assignStudent(studentId: string, body: AssignStudentBody) {
  return apiRequest(`/students/${segment(studentId)}/assign`, StudentChangeResultSchema, {
    method: 'POST',
    body,
  });
}

export function changeStudentStage(studentId: string, stage: StudentStage) {
  return apiRequest(`/students/${segment(studentId)}/stage`, StudentChangeResultSchema, {
    method: 'POST',
    body: { stage },
  });
}

export function addStudentNote(studentId: string, body: CreateNoteBody) {
  return apiRequest(`/students/${segment(studentId)}/notes`, NoteChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/**
 * Reads one sensitive field in clear. Each call is audited by the API and
 * appears on the student's timeline. The value is never cached: it lives only
 * in the mutation that asked for it, and is gone when the person hides it.
 */
export function revealStudentField(studentId: string, field: SensitiveStudentField) {
  return apiRequest(
    `/students/${segment(studentId)}/reveal/${SENSITIVE_STUDENT_FIELDS[field]}`,
    RevealedStudentFieldSchema,
    { method: 'POST', body: {} },
  );
}
