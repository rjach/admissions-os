import {
  AdminOrganisationDataRequestPageSchema,
  AdminSupportRequestPageSchema,
  SupportHandoffCodeSchema,
  SupportRequestChangeResultSchema,
  type OrganisationDataRequestKind,
  type OrganisationDataRequestStatus,
} from '@aos/shared';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { firstPage, nextPage, post, queryString } from './admin-api';
import { apiRequest } from './api-client';

/**
 * Support sessions for one tenant, and organisations' own data requests
 * across tenants. Both are what support works with; neither shows student data.
 */

export interface DataRequestFilters {
  kind?: OrganisationDataRequestKind | undefined;
  status?: OrganisationDataRequestStatus | undefined;
}

export const supportKeys = {
  requests: (organisationId: string) => ['admin', 'support', organisationId] as const,
  dataRequests: (filters: DataRequestFilters) =>
    ['admin', 'data-requests', filters.kind ?? '', filters.status ?? ''] as const,
};

export const supportRequestsQuery = (organisationId: string) =>
  infiniteQueryOptions({
    queryKey: supportKeys.requests(organisationId),
    initialPageParam: firstPage,
    getNextPageParam: nextPage,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(
        `/admin/tenants/${organisationId}/support-requests${queryString({ cursor: pageParam })}`,
        AdminSupportRequestPageSchema,
        { signal },
      ),
  });

export const dataRequestsQuery = (filters: DataRequestFilters) =>
  infiniteQueryOptions({
    queryKey: supportKeys.dataRequests(filters),
    initialPageParam: firstPage,
    getNextPageParam: nextPage,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(
        `/admin/organisation-data-requests${queryString({ ...filters, cursor: pageParam })}`,
        AdminOrganisationDataRequestPageSchema,
        { signal },
      ),
  });

const requestPath = (organisationId: string, requestId: string, action: string) =>
  `/admin/tenants/${organisationId}/support-requests/${requestId}/${action}`;

export const supportChanges = {
  request: (organisationId: string, body: unknown) =>
    post(
      `/admin/tenants/${organisationId}/support-requests`,
      SupportRequestChangeResultSchema,
      body,
    ),
  /** Returns the one-time code. Keep it in the mutation's memory only; never store it. */
  open: (organisationId: string, requestId: string, body: unknown) =>
    post(requestPath(organisationId, requestId, 'open'), SupportHandoffCodeSchema, body),
  end: (organisationId: string, requestId: string, body: unknown) =>
    post(requestPath(organisationId, requestId, 'end'), SupportRequestChangeResultSchema, body),
};
