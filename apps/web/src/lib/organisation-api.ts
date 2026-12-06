import { BranchSchema, OrganisationSettingsSchema, pageOf } from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { withQuery } from './query-string';

const BranchPageSchema = pageOf(BranchSchema);
/** The most an API page holds. Pickers take one page: a consultancy has a handful of offices. */
export const PICKER_PAGE_SIZE = 100;

export const organisationKeys = {
  settings: () => ['organisation'] as const,
};

export const branchKeys = {
  all: () => ['branches'] as const,
  picker: () => [...branchKeys.all(), 'picker'] as const,
  list: () => [...branchKeys.all(), 'list'] as const,
};

export const organisationQueryOptions = queryOptions({
  queryKey: organisationKeys.settings(),
  queryFn: ({ signal }) => apiRequest('/organisation', OrganisationSettingsSchema, { signal }),
});

/** One page of branches for pickers and for naming a branch beside a record. */
export const branchPickerQueryOptions = queryOptions({
  queryKey: branchKeys.picker(),
  queryFn: ({ signal }) =>
    apiRequest(withQuery('/branches', { limit: PICKER_PAGE_SIZE }), BranchPageSchema, { signal }),
});

/** The branches settings list, a page at a time. */
export const branchListQueryOptions = infiniteQueryOptions({
  queryKey: branchKeys.list(),
  queryFn: ({ pageParam, signal }) =>
    apiRequest(withQuery('/branches', { cursor: pageParam }), BranchPageSchema, { signal }),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});
