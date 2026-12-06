import {
  InviteMemberResultSchema,
  MemberChangeResultSchema,
  MemberSchema,
  pageOf,
  type InviteMemberBody,
} from '@aos/shared';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';

const MemberPageSchema = pageOf(MemberSchema);

export const memberKeys = {
  all: () => ['members'] as const,
  list: () => [...memberKeys.all(), 'list'] as const,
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

/** Creates an invite. @returns the link, which the API shows this once and never stores */
export function inviteMember(body: InviteMemberBody) {
  return apiRequest('/members/invite', InviteMemberResultSchema, { method: 'POST', body });
}

export async function changeMemberRole(memberId: string, role: InviteMemberBody['role']) {
  await apiRequest(`/members/${encodeURIComponent(memberId)}/role`, MemberChangeResultSchema, {
    method: 'POST',
    body: { role },
  });
}

/** Ends the member's access to this organisation. Their sessions end at once. */
export async function deactivateMember(memberId: string) {
  // The API refuses an empty JSON body, so a POST with no input sends {}.
  await apiRequest(
    `/members/${encodeURIComponent(memberId)}/deactivate`,
    MemberChangeResultSchema,
    {
      method: 'POST',
      body: {},
    },
  );
}
