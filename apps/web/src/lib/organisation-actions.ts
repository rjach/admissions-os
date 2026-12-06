import {
  BranchChangeResultSchema,
  OrganisationChangeResultSchema,
  type CreateBranchBody,
  type UpdateBranchBody,
  type UpdateOrganisationBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to the organisation and its branches, apart from the reads in organisation-api.ts. */

export function updateOrganisation(body: UpdateOrganisationBody) {
  return apiRequest('/organisation', OrganisationChangeResultSchema, { method: 'PUT', body });
}

export function createBranch(body: CreateBranchBody) {
  return apiRequest('/branches', BranchChangeResultSchema, { method: 'POST', body });
}

export function updateBranch(branchId: string, body: UpdateBranchBody) {
  return apiRequest(`/branches/${segment(branchId)}`, BranchChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

/** Closes a branch. The API refuses while students, open leads or staff remain in it. */
export function closeBranch(branchId: string) {
  return apiRequest(`/branches/${segment(branchId)}/close`, BranchChangeResultSchema, {
    method: 'POST',
    body: {},
  });
}
