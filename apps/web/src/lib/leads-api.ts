import {
  ConvertLeadResultSchema,
  CreateLeadResultSchema,
  LeadBoardSchema,
  LeadChangeResultSchema,
  LeadListItemSchema,
  LeadSchema,
  NoteSchema,
  pageOf,
  type CreateLeadBody,
  type LeadStage,
  type RecordLeadContactBody,
  type UpdateLeadBody,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

const LeadPageSchema = pageOf(LeadListItemSchema);
const NotePageSchema = pageOf(NoteSchema);

/** Filters on the leads screen. IDs and codes only, so they may sit in the address. */
export interface LeadFilters {
  stage?: LeadStage | undefined;
  source?: CreateLeadBody['source'] | undefined;
  branchId?: string | undefined;
  ownerMemberId?: string | undefined;
}

export const leadKeys = {
  all: () => ['leads'] as const,
  lists: () => [...leadKeys.all(), 'list'] as const,
  list: (filters: LeadFilters) => [...leadKeys.lists(), filters] as const,
  boards: () => [...leadKeys.all(), 'board'] as const,
  board: (filters: Pick<LeadFilters, 'branchId' | 'ownerMemberId'>) =>
    [...leadKeys.boards(), filters] as const,
  detail: (leadId: string) => [...leadKeys.all(), 'detail', leadId] as const,
  notes: (leadId: string) => [...leadKeys.all(), 'notes', leadId] as const,
};

export function leadListQueryOptions(filters: LeadFilters) {
  return infiniteQueryOptions({
    queryKey: leadKeys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/leads', { ...filters, cursor: pageParam }), LeadPageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function leadBoardQueryOptions(filters: Pick<LeadFilters, 'branchId' | 'ownerMemberId'>) {
  return queryOptions({
    queryKey: leadKeys.board(filters),
    queryFn: ({ signal }) =>
      apiRequest(withQuery('/leads/board', filters), LeadBoardSchema, { signal }),
  });
}

export function leadQueryOptions(leadId: string) {
  return queryOptions({
    queryKey: leadKeys.detail(leadId),
    queryFn: ({ signal }) => apiRequest(`/leads/${segment(leadId)}`, LeadSchema, { signal }),
  });
}

export function leadNotesQueryOptions(leadId: string) {
  return infiniteQueryOptions({
    queryKey: leadKeys.notes(leadId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/leads/${segment(leadId)}/notes`, { cursor: pageParam }),
        NotePageSchema,
        {
          signal,
        },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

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
