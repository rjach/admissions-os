import {
  ConvertLeadResultSchema,
  CreateLeadResultSchema,
  LeadChangeResultSchema,
  type CreateLeadBody,
  type LeadStage,
  type RecordLeadContactBody,
  type UpdateLeadBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes to leads. Kept apart from the reads in leads-api.ts: route loaders
  import the reads, so they sit in the first download, and the changes load
  only with the screen that makes them.
*/

export function createLead(body: CreateLeadBody) {
  return apiRequest('/leads', CreateLeadResultSchema, { method: 'POST', body });
}

export function updateLead(leadId: string, body: UpdateLeadBody) {
  return apiRequest(`/leads/${segment(leadId)}`, LeadChangeResultSchema, { method: 'PATCH', body });
}

export function changeLeadStage(leadId: string, stage: LeadStage) {
  return apiRequest(`/leads/${segment(leadId)}/stage`, LeadChangeResultSchema, {
    method: 'POST',
    body: { stage },
  });
}

/** `null` leaves the lead unassigned. */
export function assignLead(leadId: string, ownerMemberId: string | null) {
  return apiRequest(`/leads/${segment(leadId)}/assign`, LeadChangeResultSchema, {
    method: 'POST',
    body: { ownerMemberId },
  });
}

export function recordLeadContact(leadId: string, body: RecordLeadContactBody) {
  return apiRequest(`/leads/${segment(leadId)}/contacts`, LeadChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** Omitting the counsellor lets the API choose: the lead's owner, or the person converting. */
export function convertLead(leadId: string, counsellorMemberId: string | null) {
  return apiRequest(`/leads/${segment(leadId)}/convert`, ConvertLeadResultSchema, {
    method: 'POST',
    body: counsellorMemberId ? { counsellorMemberId } : {},
  });
}
