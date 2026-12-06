import {
  MAX_PAGE_SIZE,
  pageOf,
  ProviderListItemSchema,
  ProviderSchema,
  RegistrationCheckSchema,
  type ProviderListQuery,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/* Reads for `/providers`. The changes are in providers-actions.ts. */

const ProviderPageSchema = pageOf(ProviderListItemSchema);
const CheckPageSchema = pageOf(RegistrationCheckSchema);

/** Filters on the providers screen. Codes only, so they may sit in the address. */
export type ProviderFilters = Omit<ProviderListQuery, 'cursor' | 'limit' | 'status'> & {
  status?: ProviderListQuery['status'];
};

export const providerKeys = {
  all: () => ['providers'] as const,
  lists: () => [...providerKeys.all(), 'list'] as const,
  list: (filters: ProviderFilters) => [...providerKeys.lists(), filters] as const,
  /** The picker's list lives under lists too, so a change to a provider refreshes it. */
  picker: () => [...providerKeys.lists(), 'picker'] as const,
  detail: (providerId: string) => [...providerKeys.all(), 'detail', providerId] as const,
  checks: (providerId: string) => [...providerKeys.all(), 'checks', providerId] as const,
};

export function providerListQueryOptions(filters: ProviderFilters) {
  return infiniteQueryOptions({
    queryKey: providerKeys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/providers', { ...filters, cursor: pageParam }), ProviderPageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/**
 * Active providers for a picker. The API has no provider search, so the
 * picker filters one page of the largest size by name in the browser. A
 * consultancy works with tens of providers, not thousands.
 */
export const providerPickerQueryOptions = queryOptions({
  queryKey: providerKeys.picker(),
  queryFn: ({ signal }) =>
    apiRequest(withQuery('/providers', { limit: MAX_PAGE_SIZE }), ProviderPageSchema, { signal }),
});

/** One provider with its current registration check. */
export function providerQueryOptions(providerId: string) {
  return queryOptions({
    queryKey: providerKeys.detail(providerId),
    queryFn: ({ signal }) =>
      apiRequest(`/providers/${segment(providerId)}`, ProviderSchema, { signal }),
  });
}

/** Every registration check recorded for a provider, newest first. */
export function registrationChecksQueryOptions(providerId: string) {
  return infiniteQueryOptions({
    queryKey: providerKeys.checks(providerId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/providers/${segment(providerId)}/registration-checks`, { cursor: pageParam }),
        CheckPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
