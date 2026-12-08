import {
  ChannelTemplatePageSchema,
  CompleteWhatsAppConnectResultSchema,
  DisconnectWhatsAppResultSchema,
  StartWhatsAppConnectResultSchema,
  TemplateSyncStatusSchema,
  WhatsAppSettingsSchema,
  type CompleteWhatsAppConnectBody,
} from '@aos/shared';
import { infiniteQueryOptions, keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  WhatsApp settings (`/settings/whatsapp`, Release 1 area 9): the connected
  numbers, connecting through Meta's dialog, disconnecting and template sync.
  The API never returns a token; the OAuth code passes through here once and
  is never stored or logged.
*/

const CONNECT_POLL_MS = 2000;
const SYNC_POLL_MS = 2000;

export const whatsAppKeys = {
  all: () => ['whatsapp'] as const,
  settings: () => [...whatsAppKeys.all(), 'settings'] as const,
  templateSync: (channelAccountId: string) =>
    [...whatsAppKeys.all(), 'template-sync', channelAccountId] as const,
  templates: (channelAccountId: string) =>
    [...whatsAppKeys.all(), 'templates', channelAccountId] as const,
  /**
   * Keyed by the last sync's time, so a sync that finishes gives a new key and
   * the list is read again without an effect watching for it.
   */
  templatesAsOf: (channelAccountId: string, lastSyncedAt: string | null) =>
    [...whatsAppKeys.templates(channelAccountId), lastSyncedAt ?? 'never'] as const,
};

/**
 * Numbers and the latest connect attempt. Asked again every two seconds while
 * the code is being exchanged with Meta, and while an attempt waits for the
 * person in Meta's window, until `waitUntil`, when this screen opened it.
 *
 * @param waitUntil - Epoch milliseconds until which a started attempt is waited for; 0 for never
 */
export function whatsAppSettingsQueryOptions(waitUntil = 0) {
  return queryOptions({
    queryKey: whatsAppKeys.settings(),
    queryFn: ({ signal }) => apiRequest('/settings/whatsapp', WhatsAppSettingsSchema, { signal }),
    refetchInterval: (query) => {
      const status = query.state.data?.latestAttempt?.status;
      const awaited = status === 'queued' || (status === 'started' && Date.now() < waitUntil);
      return awaited ? CONNECT_POLL_MS : false;
    },
  });
}

/** Where one number's template sync stands. Asked again while it waits or runs. */
export function templateSyncQueryOptions(channelAccountId: string) {
  return queryOptions({
    queryKey: whatsAppKeys.templateSync(channelAccountId),
    queryFn: ({ signal }) =>
      apiRequest(
        `/settings/whatsapp/templates/sync/${segment(channelAccountId)}`,
        TemplateSyncStatusSchema,
        { signal },
      ),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'queued' || status === 'running' ? SYNC_POLL_MS : false;
    },
  });
}

/**
 * One number's synced templates, by name, a page at a time. The rows shown
 * stay on screen while a finished sync's list loads.
 *
 * @param lastSyncedAt - From the number's sync status; a change reads the list again
 */
export function channelTemplatesQueryOptions(
  channelAccountId: string,
  lastSyncedAt: string | null,
) {
  return infiniteQueryOptions({
    queryKey: whatsAppKeys.templatesAsOf(channelAccountId, lastSyncedAt),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery('/settings/whatsapp/templates', { channelAccountId, cursor: pageParam }),
        ChannelTemplatePageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    placeholderData: keepPreviousData,
  });
}

/** Issues a single-use state and returns Meta's dialog address for it. Owner only. */
export function startWhatsAppConnect(branchId: string) {
  return apiRequest('/settings/whatsapp/connect', StartWhatsAppConnectResultSchema, {
    method: 'POST',
    body: { branchId },
  });
}

/** Hands Meta's code and the state to the API, which exchanges them in a job. */
export function completeWhatsAppConnect(body: CompleteWhatsAppConnectBody) {
  return apiRequest('/settings/whatsapp/connect/complete', CompleteWhatsAppConnectResultSchema, {
    method: 'POST',
    body,
  });
}

export function disconnectWhatsApp(channelAccountId: string) {
  return apiRequest('/settings/whatsapp/disconnect', DisconnectWhatsAppResultSchema, {
    method: 'POST',
    body: { channelAccountId },
  });
}

/** Fetches the number's templates from Meta in a job. */
export function syncWhatsAppTemplates(channelAccountId: string) {
  return apiRequest('/settings/whatsapp/templates/sync', TemplateSyncStatusSchema, {
    method: 'POST',
    body: { channelAccountId },
  });
}
