import {
  DATA_REQUEST_STATUSES,
  DataRequestSchema,
  pageOf,
  StaffPortalMessageSchema,
  StaffStudentProfileSchema,
  StudentPortalStatusSchema,
  type DataRequestStatus,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  Reads for the staff side of the student portal (Release 1, area 8): a
  student's portal account and consent, their profile, their messages, and
  correction and deletion requests. Changes are in portal-actions.ts.
*/

const MessagePageSchema = pageOf(StaffPortalMessageSchema);
const DataRequestPageSchema = pageOf(DataRequestSchema);

export const portalKeys = {
  all: () => ['portal'] as const,
  status: (studentId: string) => [...portalKeys.all(), 'status', studentId] as const,
  profile: (studentId: string) => [...portalKeys.all(), 'profile', studentId] as const,
  messages: (studentId: string) => [...portalKeys.all(), 'messages', studentId] as const,
  /** Every list of data requests, so one decision refreshes the hub and the student record. */
  dataRequests: () => [...portalKeys.all(), 'data-requests'] as const,
  dataRequestList: (status?: DataRequestStatus) =>
    [...portalKeys.dataRequests(), 'list', status ?? 'all'] as const,
  studentDataRequests: (studentId: string) =>
    [...portalKeys.dataRequests(), 'student', studentId] as const,
};

function cursorPaged<TPage extends { nextCursor: string | null }>(
  queryKey: readonly unknown[],
  load: (cursor: string | null, signal: AbortSignal) => Promise<TPage>,
) {
  return infiniteQueryOptions({
    queryKey,
    queryFn: ({ pageParam, signal }) => load(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** The student's portal account and their latest consent record. */
export function portalStatusQueryOptions(studentId: string) {
  return queryOptions({
    queryKey: portalKeys.status(studentId),
    queryFn: ({ signal }) =>
      apiRequest(`/students/${segment(studentId)}/portal`, StudentPortalStatusSchema, { signal }),
  });
}

/** What the student wrote about themselves in the portal. Visa history stays masked. */
export function studentPortalProfileQueryOptions(studentId: string) {
  return queryOptions({
    queryKey: portalKeys.profile(studentId),
    queryFn: ({ signal }) =>
      apiRequest(`/students/${segment(studentId)}/profile`, StaffStudentProfileSchema, { signal }),
  });
}

/**
 * The conversation with the student, newest first. Reading a page marks the
 * student's messages on it as read.
 */
export function studentMessagesQueryOptions(studentId: string) {
  return cursorPaged(portalKeys.messages(studentId), (cursor, signal) =>
    apiRequest(
      withQuery(`/students/${segment(studentId)}/messages`, { cursor }),
      MessagePageSchema,
      { signal },
    ),
  );
}

/** @returns the status when the address holds a known one, otherwise undefined */
export function dataRequestStatusIn(value?: string): DataRequestStatus | undefined {
  return DATA_REQUEST_STATUSES.find((status) => status === value);
}

/** Every correction and deletion request in the organisation, newest first. Owner only. */
export function dataRequestListQueryOptions(status?: DataRequestStatus) {
  return cursorPaged(portalKeys.dataRequestList(status), (cursor, signal) =>
    apiRequest(withQuery('/data-requests', { status, cursor }), DataRequestPageSchema, {
      signal,
    }),
  );
}

/** One student's requests, newest first. Owner only. */
export function studentDataRequestsQueryOptions(studentId: string) {
  return cursorPaged(portalKeys.studentDataRequests(studentId), (cursor, signal) =>
    apiRequest(
      withQuery(`/students/${segment(studentId)}/data-requests`, { cursor }),
      DataRequestPageSchema,
      { signal },
    ),
  );
}
