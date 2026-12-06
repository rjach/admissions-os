import {
  InviteMemberResultSchema,
  MemberChangeResultSchema,
  MemberDirectoryEntrySchema,
  MemberSchema,
  pageOf,
  ReassignWorkResultSchema,
  type InviteMemberBody,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { PICKER_PAGE_SIZE } from './organisation-api';
import { segment, withQuery } from './query-string';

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

/** Creates an invite. @returns the link, which the API shows this once and never stores */
export function inviteMember(body: InviteMemberBody) {
  return apiRequest('/members/invite', InviteMemberResultSchema, { method: 'POST', body });
}

export async function changeMemberRole(memberId: string, role: InviteMemberBody['role']) {
  await apiRequest(`/members/${segment(memberId)}/role`, MemberChangeResultSchema, {
    method: 'POST',
    body: { role },
  });
}

/** Ends the member's access to this organisation. Their sessions end at once. */
export async function deactivateMember(memberId: string) {
  // The API refuses an empty JSON body, so a POST with no input sends {}.
  await apiRequest(`/members/${segment(memberId)}/deactivate`, MemberChangeResultSchema, {
    method: 'POST',
    body: {},
  });
}

/** Replaces the offices a member works in. */
export async function setMemberBranches(memberId: string, branchIds: string[]) {
  await apiRequest(`/members/${segment(memberId)}/branches`, MemberChangeResultSchema, {
    method: 'POST',
    body: { branchIds },
  });
}

/** Moves a member's students, open leads and open tasks to a colleague. @returns how many moved */
export function reassignMemberWork(memberId: string, toMemberId: string) {
  return apiRequest(`/members/${segment(memberId)}/reassign`, ReassignWorkResultSchema, {
    method: 'POST',
    body: { toMemberId },
  });
}
