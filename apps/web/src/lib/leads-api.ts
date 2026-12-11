import {
  DEFAULT_PAGE_SIZE,
  LeadBoardSchema,
  LeadListItemSchema,
  LeadSchema,
  NoteSchema,
  pageOf,
  type CreateLeadBody,
  type LeadStage,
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
  search: (filters: LeadFilters, text: string) =>
    [...leadKeys.lists(), 'search', filters, text] as const,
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

/**
 * Leads whose name, phone or email matches. The text travels in a request
 * body, never the address (personal-data.md); the API audits each search.
 */
export function leadSearchQueryOptions(filters: LeadFilters, text: string) {
  return infiniteQueryOptions({
    queryKey: leadKeys.search(filters, text),
    queryFn: ({ pageParam, signal }) =>
      apiRequest('/leads/search', LeadPageSchema, {
        method: 'POST',
        body: {
          ...filters,
          text,
          limit: DEFAULT_PAGE_SIZE,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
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
