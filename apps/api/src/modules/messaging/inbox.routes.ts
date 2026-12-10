import {
  AssignConversationBodySchema,
  ConversationChangeResultSchema,
  ConversationListItemSchema,
  ConversationListQuerySchema,
  ConversationNoteSchema,
  ConversationParamsSchema,
  ConversationSchema,
  ConversationSearchBodySchema,
  ChannelTemplatePageSchema,
  ChannelTemplatesQuerySchema,
  ConversationTemplatesSchema,
  HeldMessageChangeResultSchema,
  HeldMessageParamsSchema,
  HeldMessageSchema,
  HeldMessagesQuerySchema,
  CreateConversationNoteBodySchema,
  DocumentHandledBodySchema,
  InboxMessageSchema,
  InboxPageQuerySchema,
  InboxSuggestionSchema,
  LinkConversationBodySchema,
  pageOf,
  RecordOptInBodySchema,
  RequestSuggestionBodySchema,
  RequestSuggestionResultSchema,
  SendMessageBodySchema,
  SendMessageResultSchema,
  SuggestionParamsSchema,
  SyncTemplatesBodySchema,
  TemplateSyncParamsSchema,
  TemplateSyncStatusSchema,
} from '@aos/shared';
import type { AiGatewayDeps } from '../ai';
import type { Clock } from '../../platform/auth/session';
import type { TenantTransaction } from '../../platform/db/database';
import type { Actor } from '../../platform/context';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  addConversationNote,
  assignConversation,
  linkConversation,
  markDocumentHandled,
  recordOptIn,
  recordOptOut,
  setConversationStatus,
} from './conversation-changes.service';
import { cancelHeldMessage, listHeldMessages, sendHeldMessage } from './held-sends.service';
import type { InboxViewer } from './inbox-scope';
import {
  listConversationNotes,
  listConversations,
  listMessages,
  markConversationRead,
  readConversation,
  searchConversations,
} from './inbox.service';
import { sendMessage, sendUploadLink } from './send.service';
import { assistanceBlock, readSuggestion, requestSuggestion } from './suggestions.service';
import {
  listChannelTemplates,
  listConversationTemplates,
  readTemplateSync,
  requestTemplateSync,
} from './templates.service';

export interface InboxDependencies {
  clock: Clock;
  /** PORTAL_ORIGIN, or undefined when the student portal is off. */
  portalOrigin: string | undefined;
  /** The AI gateway. Absent: suggestions answer `ai_unavailable`. */
  ai: AiGatewayDeps | undefined;
}

const BASE = '/inbox/conversations/:conversationId';

const conversationResource = (result: { conversationId: string }) => ({
  type: 'conversation',
  id: result.conversationId,
});
const messageResource = (result: { id: string }) => ({ type: 'message', id: result.id });
const heldMessageResource = (result: { messageId: string }) => ({
  type: 'message',
  id: result.messageId,
});

async function viewerOf(db: TenantTransaction, actor: Actor): Promise<InboxViewer> {
  return { actor, memberId: await findActorMemberId(db, actor) };
}

function readRoutes(dependencies: InboxDependencies): RegisteredRoute[] {
  const { clock, portalOrigin, ai } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/inbox/conversations',
      action: 'inbox.read',
      input: { query: ConversationListQuerySchema },
      output: pageOf(ConversationListItemSchema),
      handler: async ({ db, actor, query }) =>
        listConversations(db, await viewerOf(db, actor), query, clock()),
    }),
    tenantRoute({
      // Search text is personal data: it travels in a body, never a URL, and each search is audited.
      method: 'POST',
      url: '/inbox/conversations/search',
      action: 'inbox.read',
      // Open while suspended, and to a support session: a read sent as a POST.
      allowedWhileSuspended: true,
      allowedForSupport: true,
      input: { body: ConversationSearchBodySchema },
      output: pageOf(ConversationListItemSchema),
      audit: {
        action: 'conversation.search',
        resource: () => ({ type: 'conversation', id: 'search' }),
      },
      handler: async ({ db, actor, body }) =>
        searchConversations(db, await viewerOf(db, actor), body, clock()),
    }),
    tenantRoute({
      method: 'GET',
      url: BASE,
      action: 'inbox.read',
      input: { params: ConversationParamsSchema },
      output: ConversationSchema,
      handler: async ({ db, actor, params }) =>
        readConversation(db, await viewerOf(db, actor), params.conversationId, {
          now: clock(),
          portalOrigin,
          assistanceFor: (studentId) => assistanceBlock(ai, studentId),
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: `${BASE}/messages`,
      action: 'inbox.read',
      input: { params: ConversationParamsSchema, query: InboxPageQuerySchema },
      output: pageOf(InboxMessageSchema),
      handler: async ({ db, actor, params, query }) =>
        listMessages(db, await viewerOf(db, actor), params.conversationId, query),
    }),
    tenantRoute({
      method: 'GET',
      url: `${BASE}/notes`,
      action: 'inbox.read',
      input: { params: ConversationParamsSchema, query: InboxPageQuerySchema },
      output: pageOf(ConversationNoteSchema),
      handler: async ({ db, actor, params, query }) =>
        listConversationNotes(db, await viewerOf(db, actor), params.conversationId, query),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/read`,
      action: 'inbox.read',
      // Open while suspended: marking a conversation read is part of reading.
      allowedWhileSuspended: true,
      input: { params: ConversationParamsSchema },
      output: ConversationChangeResultSchema,
      audit: { action: 'conversation.mark_read', resource: conversationResource },
      handler: async ({ db, actor, params }) =>
        markConversationRead(db, await viewerOf(db, actor), params.conversationId),
    }),
  ];
}

/**
 * Sends held after a suspension (founder, 10 December 2026): the people who may
 * reply list them, and send or cancel each. Neither runs while suspended.
 */
function heldSendRoutes(clock: Clock): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/inbox/held-messages',
      action: 'inbox.reply',
      input: { query: HeldMessagesQuerySchema },
      output: pageOf(HeldMessageSchema),
      handler: async ({ db, actor, query }) =>
        listHeldMessages(db, await viewerOf(db, actor), query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/inbox/held-messages/:messageId/send',
      action: 'inbox.reply',
      input: { params: HeldMessageParamsSchema },
      output: HeldMessageChangeResultSchema,
      audit: { action: 'whatsapp_message.send_held', resource: heldMessageResource },
      handler: async ({ db, actor, params, requestId }) =>
        sendHeldMessage(db, await viewerOf(db, actor), params.messageId, {
          now: clock(),
          requestId,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/inbox/held-messages/:messageId/cancel',
      action: 'inbox.reply',
      input: { params: HeldMessageParamsSchema },
      output: HeldMessageChangeResultSchema,
      audit: { action: 'whatsapp_message.cancel_held', resource: heldMessageResource },
      handler: async ({ db, actor, params }) =>
        cancelHeldMessage(db, await viewerOf(db, actor), params.messageId, clock()),
    }),
  ];
}

function sendRoutes(dependencies: InboxDependencies): RegisteredRoute[] {
  const { clock, portalOrigin } = dependencies;
  return [
    tenantRoute({
      method: 'POST',
      url: `${BASE}/messages`,
      action: 'inbox.reply',
      input: { params: ConversationParamsSchema, body: SendMessageBodySchema },
      output: SendMessageResultSchema,
      audit: { action: 'whatsapp_message.send', resource: messageResource },
      handler: async ({ db, actor, params, body, requestId }) =>
        sendMessage(db, await viewerOf(db, actor), params.conversationId, body, {
          now: clock(),
          requestId,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/upload-link`,
      action: 'inbox.reply',
      input: { params: ConversationParamsSchema },
      output: SendMessageResultSchema,
      audit: { action: 'whatsapp_message.upload_link', resource: messageResource },
      handler: async ({ db, actor, params, requestId }) =>
        sendUploadLink(db, await viewerOf(db, actor), params.conversationId, {
          now: clock(),
          requestId,
          portalOrigin,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/document-handled`,
      action: 'inbox.reply',
      input: { params: ConversationParamsSchema, body: DocumentHandledBodySchema },
      output: ConversationChangeResultSchema,
      audit: { action: 'conversation.document_handled', resource: conversationResource },
      handler: async ({ db, actor, params, body }) =>
        markDocumentHandled(db, await viewerOf(db, actor), params.conversationId, body, clock()),
    }),
    tenantRoute({
      method: 'GET',
      url: `${BASE}/templates`,
      action: 'inbox.reply',
      input: { params: ConversationParamsSchema },
      output: ConversationTemplatesSchema,
      handler: async ({ db, actor, params }) =>
        listConversationTemplates(db, await viewerOf(db, actor), params.conversationId, clock()),
    }),
  ];
}

function changeRoutes(dependencies: InboxDependencies): RegisteredRoute[] {
  const { clock } = dependencies;
  const statusRoute = (url: string, status: 'open' | 'closed', auditAction: string) =>
    tenantRoute({
      method: 'POST',
      url,
      action: 'inbox.update',
      input: { params: ConversationParamsSchema },
      output: ConversationChangeResultSchema,
      audit: { action: auditAction, resource: conversationResource },
      handler: async ({ db, actor, params }) =>
        setConversationStatus(db, await viewerOf(db, actor), params.conversationId, status),
    });
  return [
    tenantRoute({
      method: 'POST',
      url: `${BASE}/assign`,
      action: 'inbox.assign',
      input: { params: ConversationParamsSchema, body: AssignConversationBodySchema },
      output: ConversationChangeResultSchema,
      audit: { action: 'conversation.assign', resource: conversationResource },
      handler: async ({ db, actor, params, body }) =>
        assignConversation(db, await viewerOf(db, actor), params.conversationId, body.memberId),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/notes`,
      action: 'inbox.note',
      input: { params: ConversationParamsSchema, body: CreateConversationNoteBodySchema },
      output: ConversationNoteSchema,
      audit: {
        action: 'conversation_note.create',
        resource: (result) => ({ type: 'conversation_note', id: result.id }),
      },
      handler: async ({ db, actor, params, body }) =>
        addConversationNote(db, await viewerOf(db, actor), params.conversationId, body.text),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/link`,
      action: 'inbox.update',
      input: { params: ConversationParamsSchema, body: LinkConversationBodySchema },
      output: ConversationChangeResultSchema,
      audit: { action: 'conversation.link', resource: conversationResource },
      handler: async ({ db, actor, params, body }) =>
        linkConversation(db, await viewerOf(db, actor), params.conversationId, body),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/opt-in`,
      action: 'inbox.update',
      input: { params: ConversationParamsSchema, body: RecordOptInBodySchema },
      output: ConversationChangeResultSchema,
      audit: { action: 'conversation.opt_in', resource: conversationResource },
      handler: async ({ db, actor, params, body }) =>
        recordOptIn(db, await viewerOf(db, actor), params.conversationId, body, clock()),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/opt-out`,
      action: 'inbox.update',
      // Open while suspended: recording that a contact asked to stop messages is never blocked.
      allowedWhileSuspended: true,
      input: { params: ConversationParamsSchema },
      output: ConversationChangeResultSchema,
      audit: { action: 'conversation.opt_out', resource: conversationResource },
      handler: async ({ db, actor, params }) =>
        recordOptOut(db, await viewerOf(db, actor), params.conversationId, clock()),
    }),
    statusRoute(`${BASE}/close`, 'closed', 'conversation.close'),
    statusRoute(`${BASE}/reopen`, 'open', 'conversation.reopen'),
  ];
}

function suggestionRoutes(dependencies: InboxDependencies): RegisteredRoute[] {
  const { clock, ai } = dependencies;
  return [
    tenantRoute({
      method: 'POST',
      url: `${BASE}/suggestions`,
      action: 'inbox.suggest',
      input: { params: ConversationParamsSchema, body: RequestSuggestionBodySchema },
      output: RequestSuggestionResultSchema,
      audit: {
        action: 'inbox_suggestion.request',
        resource: (result) => ({ type: 'inbox_suggestion', id: result.suggestionId }),
      },
      handler: async ({ db, actor, params, body, requestId }) =>
        requestSuggestion(db, await viewerOf(db, actor), params.conversationId, body.kind, {
          ai,
          now: clock(),
          requestId,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: `${BASE}/suggestions/:suggestionId`,
      action: 'inbox.suggest',
      input: { params: SuggestionParamsSchema },
      output: InboxSuggestionSchema,
      handler: async ({ db, actor, params }) =>
        readSuggestion(db, await viewerOf(db, actor), params.conversationId, params.suggestionId),
    }),
  ];
}

function templateSyncRoutes(dependencies: InboxDependencies): RegisteredRoute[] {
  const { clock } = dependencies;
  return [
    tenantRoute({
      method: 'POST',
      url: '/settings/whatsapp/templates/sync',
      action: 'whatsapp.manage',
      input: { body: SyncTemplatesBodySchema },
      output: TemplateSyncStatusSchema,
      audit: {
        action: 'whatsapp.template_sync_request',
        resource: (result) => ({ type: 'channel_account', id: result.channelAccountId }),
      },
      handler: ({ db, actor, body, requestId }) =>
        requestTemplateSync(db, actor, body.channelAccountId, { now: clock(), requestId }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/settings/whatsapp/templates',
      action: 'whatsapp.read',
      input: { query: ChannelTemplatesQuerySchema },
      output: ChannelTemplatePageSchema,
      handler: ({ db, query }) => listChannelTemplates(db, query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/settings/whatsapp/templates/sync/:channelAccountId',
      action: 'whatsapp.read',
      input: { params: TemplateSyncParamsSchema },
      output: TemplateSyncStatusSchema,
      handler: ({ db, params }) => readTemplateSync(db, params.channelAccountId),
    }),
  ];
}

/**
 * `/inbox`: conversations, messages, notes, sending, templates, assignment,
 * links, opt-in, status and AI suggestions; and the template sync in settings.
 *
 * @returns The routes, for routes.ts
 */
export function inboxRoutes(dependencies: InboxDependencies): RegisteredRoute[] {
  return [
    ...readRoutes(dependencies),
    ...sendRoutes(dependencies),
    ...heldSendRoutes(dependencies.clock),
    ...changeRoutes(dependencies),
    ...suggestionRoutes(dependencies),
    ...templateSyncRoutes(dependencies),
  ];
}
