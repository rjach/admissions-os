import { MemberDirectoryEntrySchema, MemberSchema, pageOf } from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { PICKER_PAGE_SIZE } from './organisation-api';
import { withQuery } from './query-string';

const MemberPageSchema = pageOf(MemberSchema);
const DirectoryPageSchema = pageOf(MemberDirectoryEntrySchema);

export const memberKeys = {
  all: () => ['members'] as const,
  list: () => [...memberKeys.all(), 'list'] as const,
  directory: () => [...memberKeys.all(), 'directory'] as const,
};

function membersPath(cursor: string | null): string {
  if (!cursor) return '/members';
  return `/members?${new URLSearchParams({ cursor }).toString()}`;
}

/** The team list, a page at a time, in the order the API returns it. */
export const membersQueryOptions = infiniteQueryOptions({
  queryKey: memberKeys.list(),
  queryFn: ({ pageParam, signal }) =>
    apiRequest(membersPath(pageParam), MemberPageSchema, { signal }),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});

/**
 * Active colleagues by name, for every person picker. One page: the directory
 * has no search yet, and a consultancy's staff fit in it.
 */
export const directoryQueryOptions = queryOptions({
  queryKey: memberKeys.directory(),
  queryFn: ({ signal }) =>
    apiRequest(withQuery('/members/directory', { limit: PICKER_PAGE_SIZE }), DirectoryPageSchema, {
      signal,
    }),
});
