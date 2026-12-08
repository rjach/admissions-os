import {
  LeadListItemSchema,
  CONVERSATION_STATUSES,
  CONVERSATION_VIEWS,
  ConversationListItemSchema,
  ConversationNoteSchema,
  ConversationSchema,
  ConversationTemplatesSchema,
  InboxMessageSchema,
  InboxSuggestionSchema,
  pageOf,
  type ConversationStatus,
  type ConversationView,
  type InboxMessage,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions, type InfiniteData } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { leadKeys } from './leads-api';
import { PICKER_PAGE_SIZE } from './organisation-api';
import { segment, withQuery } from './query-string';

/*
  Reads for the WhatsApp inbox (`/inbox`, Release 1 area 9). Changes are in
  inbox-actions.ts. Only the split chunks import this file, so the shared
  inbox schemas stay out of the first download (learning log, 8 December 2026).
*/

const ConversationPageSchema = pageOf(ConversationListItemSchema);
const MessagePageSchema = pageOf(InboxMessageSchema);
const NotePageSchema = pageOf(ConversationNoteSchema);
const LeadPageSchema = pageOf(LeadListItemSchema);

/** While a message of ours waits for the send job, ask often; otherwise now and then for new ones. */
const QUEUED_POLL_MS = 3000;
const THREAD_POLL_MS = 20_000;
const LIST_POLL_MS = 30_000;
/** The reply window is computed by the server and closes with time, so the detail is asked again. */
const CONVERSATION_POLL_MS = 60_000;
const SUGGESTION_POLL_MS = 2000;

export const DEFAULT_CONVERSATION_VIEW: ConversationView = 'all';
export const DEFAULT_CONVERSATION_STATUS: ConversationStatus = 'open';

export interface ConversationFilters {
  view: ConversationView;
  status: ConversationStatus;
}

export const inboxKeys = {
  all: () => ['inbox'] as const,
  lists: () => [...inboxKeys.all(), 'list'] as const,
  list: (filters: ConversationFilters) => [...inboxKeys.lists(), filters] as const,
  conversation: (conversationId: string) =>
    [...inboxKeys.all(), 'conversation', conversationId] as const,
  detail: (conversationId: string) =>
    [...inboxKeys.conversation(conversationId), 'detail'] as const,
  messages: (conversationId: string) =>
    [...inboxKeys.conversation(conversationId), 'messages'] as const,
  notes: (conversationId: string) => [...inboxKeys.conversation(conversationId), 'notes'] as const,
  templates: (conversationId: string) =>
    [...inboxKeys.conversation(conversationId), 'templates'] as const,
  suggestion: (conversationId: string, suggestionId: string) =>
    [...inboxKeys.conversation(conversationId), 'suggestion', suggestionId] as const,
};

/** @returns the view when the address holds a known one, otherwise the default */
export function conversationViewIn(value?: string): ConversationView {
  return CONVERSATION_VIEWS.find((view) => view === value) ?? DEFAULT_CONVERSATION_VIEW;
}

/** @returns the status when the address holds a known one, otherwise the default */
export function conversationStatusIn(value?: string): ConversationStatus {
  return CONVERSATION_STATUSES.find((status) => status === value) ?? DEFAULT_CONVERSATION_STATUS;
}

/** Conversations the person may see, latest message first. */
export function conversationListQueryOptions(filters: ConversationFilters) {
  return infiniteQueryOptions({
    queryKey: inboxKeys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery('/inbox/conversations', { ...filters, cursor: pageParam }),
        ConversationPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchInterval: LIST_POLL_MS,
  });
}

/** One conversation, with what may be sent now and why not. */
export function conversationQueryOptions(conversationId: string) {
  return queryOptions({
    queryKey: inboxKeys.detail(conversationId),
    queryFn: ({ signal }) =>
      apiRequest(`/inbox/conversations/${segment(conversationId)}`, ConversationSchema, {
        signal,
      }),
    refetchInterval: CONVERSATION_POLL_MS,
  });
}

function hasQueuedMessage(data: InfiniteData<{ items: InboxMessage[] }> | undefined): boolean {
  return (
    data?.pages.some((page) =>
      page.items.some(
        (message) => message.direction === 'outbound' && message.deliveryState === 'queued',
      ),
    ) ?? false
  );
}

/** The messages, newest first. Reading them does not mark them read: see markConversationRead. */
export function conversationMessagesQueryOptions(conversationId: string) {
  return infiniteQueryOptions({
    queryKey: inboxKeys.messages(conversationId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/inbox/conversations/${segment(conversationId)}/messages`, {
          cursor: pageParam,
        }),
        MessagePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchInterval: (query) =>
      hasQueuedMessage(query.state.data) ? QUEUED_POLL_MS : THREAD_POLL_MS,
  });
}

/** Internal notes, newest first. Immutable. */
export function conversationNotesQueryOptions(conversationId: string) {
  return infiniteQueryOptions({
    queryKey: inboxKeys.notes(conversationId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/inbox/conversations/${segment(conversationId)}/notes`, { cursor: pageParam }),
        NotePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** The templates of the conversation's number, and whether one may be sent now. */
export function conversationTemplatesQueryOptions(conversationId: string) {
  return queryOptions({
    queryKey: inboxKeys.templates(conversationId),
    queryFn: ({ signal }) =>
      apiRequest(
        `/inbox/conversations/${segment(conversationId)}/templates`,
        ConversationTemplatesSchema,
        { signal },
      ),
  });
}

/** One AI suggestion, asked again while the job is still working on it. */
export function suggestionQueryOptions(conversationId: string, suggestionId: string) {
  return queryOptions({
    queryKey: inboxKeys.suggestion(conversationId, suggestionId),
    queryFn: ({ signal }) =>
      apiRequest(
        `/inbox/conversations/${segment(conversationId)}/suggestions/${segment(suggestionId)}`,
        InboxSuggestionSchema,
        { signal },
      ),
    refetchInterval: (query) =>
      query.state.data?.status === 'queued' ? SUGGESTION_POLL_MS : false,
  });
}

/**
 * The newest enquiries the person may see, for linking a conversation by name.
 * The API has no lead search yet, so the picker filters this page in the browser.
 */
export const leadPickerQueryOptions = queryOptions({
  queryKey: [...leadKeys.lists(), 'picker'] as const,
  queryFn: ({ signal }) =>
    apiRequest(withQuery('/leads', { limit: PICKER_PAGE_SIZE }), LeadPageSchema, { signal }),
});

/**
 * The list's filters from the address, with the defaults for anything missing
 * or unknown. Here, not in the route file, so the shared lists stay out of the
 * first download.
 */
export function inboxFiltersOf(search: { view?: string; status?: string }): ConversationFilters {
  return { view: conversationViewIn(search.view), status: conversationStatusIn(search.status) };
}
