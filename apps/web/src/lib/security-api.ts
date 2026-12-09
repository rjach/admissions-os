import {
  OrganisationDataRequestPageSchema,
  RetentionScheduleSchema,
  SecuritySettingsSchema,
  SupportRequestPageSchema,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { withQuery } from './query-string';

/*
  Reads for `/settings/security` and `/settings/data` (Release 1, area 11):
  security settings, Admissions OS support's requests for access, the
  organisation's own export and deletion requests, and the retention
  schedule. Changes are in security-actions.ts.
*/

/** How often the request list is asked about while an export is being prepared. */
const EXPORT_POLL_MS = 5000;
const PREPARING = new Set(['requested', 'in_progress']);

export const securityKeys = {
  settings: () => ['security-settings'] as const,
  supportRequests: () => ['support-access-requests'] as const,
  organisationDataRequests: () => ['organisation-data-requests'] as const,
  retention: () => ['retention-schedule'] as const,
};

export const securitySettingsQueryOptions = queryOptions({
  queryKey: securityKeys.settings(),
  queryFn: ({ signal }) => apiRequest('/settings/security', SecuritySettingsSchema, { signal }),
});

/** Admissions OS support's requests to read the organisation's records, newest first. */
export const supportRequestsQueryOptions = infiniteQueryOptions({
  queryKey: securityKeys.supportRequests(),
  queryFn: ({ pageParam, signal }) =>
    apiRequest(
      withQuery('/support-access-requests', { cursor: pageParam }),
      SupportRequestPageSchema,
      {
        signal,
      },
    ),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});

/**
 * The organisation's own export and deletion requests, newest first. Asked
 * again every few seconds while an export is being prepared, so the
 * Download button appears without a reload.
 */
export const organisationDataRequestsQueryOptions = infiniteQueryOptions({
  queryKey: securityKeys.organisationDataRequests(),
  queryFn: ({ pageParam, signal }) =>
    apiRequest(
      withQuery('/organisation-data-requests', { cursor: pageParam }),
      OrganisationDataRequestPageSchema,
      { signal },
    ),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
  refetchInterval: (query) => {
    const preparing = query.state.data?.pages.some((page) =>
      page.items.some((request) => request.kind === 'export' && PREPARING.has(request.status)),
    );
    return preparing ? EXPORT_POLL_MS : false;
  },
});

export const retentionScheduleQueryOptions = queryOptions({
  queryKey: securityKeys.retention(),
  queryFn: ({ signal }) => apiRequest('/retention-schedule', RetentionScheduleSchema, { signal }),
});
