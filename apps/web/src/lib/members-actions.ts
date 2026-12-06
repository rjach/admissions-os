import {
  InviteMemberResultSchema,
  MemberChangeResultSchema,
  ReassignWorkResultSchema,
  type InviteMemberBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to the team, apart from the reads in members-api.ts so they load with the screen. */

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
