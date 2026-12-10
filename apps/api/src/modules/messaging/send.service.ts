import { randomBytes } from 'node:crypto';
import type { InboxMessage, SendMessageBody } from '@aos/shared';
import { recordAudit } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob } from '../../platform/jobs';
import { loadMemberNames } from '../members';
import { portalSignInUrl } from '../portal';
import { findUsablePortalAccount } from './inbox.service';
import { loadVisibleConversation, type ConversationCore, type InboxViewer } from './inbox-scope';
import { toInboxMessage, MESSAGE_VIEW_FIELDS } from './message-view';
import { WHATSAPP_SEND_JOB } from './messaging-job-kinds';
import { replyWindow, templatesAllowed } from './reply-window';

/**
 * Sending from the inbox (area 9, part B). A named person presses send: the
 * message is saved `queued` in the request's transaction with a
 * `whatsapp.send` job, which calls Meta outside any transaction. Staff text is
 * the staff member's own and is not filtered; only model text is.
 */

/** Until the send job has Meta's ID, an outbound message holds this prefix and a random part. */
export const PENDING_META_ID_PREFIX = 'pending:';
const PENDING_ID_BYTES = 12;
const POSITIONAL_VARIABLE = /\{\{\s*(\d{1,2})\s*\}\}/g;

const WINDOW_CLOSED =
  'The 24-hour window is closed: the contact has not written in the last 24 hours. Send an approved template instead';
const OPT_IN_MISSING =
  'Outside the 24-hour window a template needs the contact’s opt-in. Record it first';
const NUMBER_DISCONNECTED = 'This WhatsApp number is disconnected. Connect it again in settings';
/** The refusal of a template Meta has not approved, or no longer approves. */
export const TEMPLATE_NOT_APPROVED =
  'Only templates Meta has approved can be sent. Sync templates and try again';

/**
 * The sentence the upload link button sends, usually after a document arrived
 * in chat. English only until a native speaker writes the Nepali one (recorded
 * decision, release plan area 9; CLAUDE.md, writing style).
 */
export function uploadLinkText(signInUrl: string): string {
  return `Thank you. Please upload it in your student portal so we can check it: ${signInUrl}`;
}

/** Outcomes of a reply suggestion that carry text a person may send. */
const SENDABLE_OUTCOMES: ReadonlySet<string> = new Set(['reply', 'refer_to_documentation_officer']);
const SUGGESTION_NOT_USABLE =
  'Only a ready reply suggestion with a draft can be the source of a message';

/**
 * Loads the suggestion a text started from, through the tenant client and only
 * within this conversation, and writes its audit event in the send's transaction.
 *
 * @returns The suggestion's ID, to store on the message
 * @throws AppError not_found for a suggestion of another conversation or organisation;
 *   invalid_input for a summary, or a reply that is not ready or has no draft
 */
async function useSuggestion(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  suggestionId: string,
  requestId: string,
): Promise<string> {
  const suggestion = await db.inboxSuggestion.findFirst({
    where: { id: suggestionId, conversationId },
    select: { id: true, kind: true, status: true, outcome: true },
  });
  if (!suggestion) throw notFound('Suggestion', { suggestionId });
  const usable =
    suggestion.kind === 'reply' &&
    suggestion.status === 'ready' &&
    suggestion.outcome !== null &&
    SENDABLE_OUTCOMES.has(suggestion.outcome);
  if (!usable) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'body.fromSuggestionId', message: SUGGESTION_NOT_USABLE }],
      logContext: { suggestionId },
    });
  }
  // The route's own event names the message; this one ties the send to the AI draft.
  await recordAudit(db, viewer.actor, requestId, {
    action: 'inbox_suggestion.sent_from',
    resourceType: 'inbox_suggestion',
    resourceId: suggestion.id,
  });
  return suggestion.id;
}

/** What a send needs to know about the request. */
export interface SendRequest {
  now: Date;
  requestId: string;
}

interface OutboundContent {
  type: 'text' | 'template';
  text: string | null;
  templateName?: string;
  templateLanguage?: string;
  templateParameters?: readonly string[];
  fromSuggestionId?: string;
}

/**
 * @returns The number a conversation came in on, when it is still connected
 * @throws AppError conflict when it is disconnected
 */
export async function loadConnectedChannel(db: TenantTransaction, channelAccountId: string) {
  const channel = await db.channelAccount.findUniqueOrThrow({
    where: { id: channelAccountId },
    select: { id: true, wabaId: true, status: true },
  });
  if (channel.status !== 'connected') {
    throw new AppError('conflict', NUMBER_DISCONNECTED, {
      logContext: { channelAccountId },
    });
  }
  return channel;
}

/** The refusal of free text outside the 24-hour window. */
export function windowClosed(conversationId: string): AppError {
  return new AppError('whatsapp_window_closed', WINDOW_CLOSED, { logContext: { conversationId } });
}

/**
 * Saves the message as queued, queues its send, and moves the conversation
 * to the top. Sending to a closed conversation reopens it.
 */
async function queueOutbound(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversation: ConversationCore,
  content: OutboundContent,
  request: SendRequest,
): Promise<InboxMessage> {
  const message = await db.message.create({
    data: {
      orgId: viewer.actor.orgId,
      conversationId: conversation.id,
      direction: 'outbound',
      type: content.type,
      text: content.text,
      templateName: content.templateName ?? null,
      templateLanguage: content.templateLanguage ?? null,
      templateParameters: [...(content.templateParameters ?? [])],
      metaMessageId: `${PENDING_META_ID_PREFIX}${randomBytes(PENDING_ID_BYTES).toString('hex')}`,
      sentAt: request.now,
      deliveryState: 'queued',
      sentByMemberId: viewer.memberId,
      ...(content.fromSuggestionId === undefined
        ? {}
        : { fromSuggestionId: content.fromSuggestionId }),
    },
    select: MESSAGE_VIEW_FIELDS,
  });
  await enqueueJob(
    db,
    { orgId: viewer.actor.orgId, userId: viewer.actor.userId, requestId: request.requestId },
    WHATSAPP_SEND_JOB,
    { messageId: message.id },
    request.now,
  );
  await db.conversation.update({
    where: { id: conversation.id },
    data: { lastMessageAt: request.now, status: 'open', awaitingReply: false },
    select: { id: true },
  });
  return toInboxMessage(message, await loadMemberNames(db, [viewer.memberId]));
}

/**
 * Refuses a template outside the 24-hour window when no opt-in is recorded.
 *
 * @throws AppError whatsapp_opt_in_missing
 */
export function assertTemplatesAllowed(conversation: ConversationCore, now: Date): void {
  if (templatesAllowed(replyWindow(conversation.lastInboundAt, now), conversation.optInAt)) return;
  throw new AppError('whatsapp_opt_in_missing', OPT_IN_MISSING, {
    logContext: { conversationId: conversation.id },
  });
}

/**
 * Fills a template body's `{{n}}` with the variables, for the inbox record.
 *
 * @param bodyText - The body as synced, or null
 * @param parameters - In order
 * @returns The text as the contact reads it, or null when the body is not known
 */
export function renderTemplate(
  bodyText: string | null,
  parameters: readonly string[],
): string | null {
  if (bodyText === null) return null;
  return bodyText.replace(
    POSITIONAL_VARIABLE,
    (placeholder, index: string) => parameters[Number(index) - 1] ?? placeholder,
  );
}

async function templateContent(
  db: TenantTransaction,
  conversation: ConversationCore,
  channel: { wabaId: string },
  body: Extract<SendMessageBody, { kind: 'template' }>,
  now: Date,
): Promise<OutboundContent> {
  const template = await db.messageTemplate.findUnique({
    where: { id: body.templateId },
    select: {
      id: true,
      wabaId: true,
      name: true,
      language: true,
      status: true,
      bodyText: true,
      parameterCount: true,
    },
  });
  // A template of another number's account cannot be sent from this one.
  if (template?.wabaId !== channel.wabaId) {
    throw notFound('Template', { templateId: body.templateId });
  }
  if (template.status !== 'approved') {
    throw new AppError('conflict', TEMPLATE_NOT_APPROVED, {
      logContext: { templateId: template.id },
    });
  }
  const expected = template.parameterCount ?? 0;
  if (body.parameters.length !== expected) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [
        {
          path: 'body.parameters',
          message: `This template takes ${String(expected)} value${expected === 1 ? '' : 's'}`,
        },
      ],
    });
  }
  assertTemplatesAllowed(conversation, now);
  return {
    type: 'template',
    text: renderTemplate(template.bodyText, body.parameters),
    templateName: template.name,
    templateLanguage: template.language,
    templateParameters: body.parameters,
  };
}

/**
 * Sends a reply: free text inside the 24-hour window, or an approved template
 * inside the window or with an opt-in recorded.
 *
 * @returns The message, `queued`
 * @throws AppError not_found outside scope, for a template of another number or a
 *   suggestion of another conversation; invalid_input for a suggestion that is not a
 *   ready reply; whatsapp_window_closed; whatsapp_opt_in_missing; conflict for a disconnected
 *   number or a template not approved; invalid_input for the wrong number of variables
 */
export async function sendMessage(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  body: SendMessageBody,
  request: SendRequest,
): Promise<InboxMessage> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const channel = await loadConnectedChannel(db, conversation.channelAccountId);
  if (body.kind === 'text') {
    if (!replyWindow(conversation.lastInboundAt, request.now).open) {
      throw windowClosed(conversation.id);
    }
    const fromSuggestionId =
      body.fromSuggestionId === undefined
        ? undefined
        : await useSuggestion(
            db,
            viewer,
            conversation.id,
            body.fromSuggestionId,
            request.requestId,
          );
    return queueOutbound(
      db,
      viewer,
      conversation,
      { type: 'text', text: body.text, ...(fromSuggestionId ? { fromSuggestionId } : {}) },
      request,
    );
  }
  const content = await templateContent(db, conversation, channel, body, request.now);
  return queueOutbound(db, viewer, conversation, content, request);
}

/**
 * The upload link button: sends the student's portal sign-in link as text,
 * so documents arrive through the upload check and not in chat. Clears the
 * document-received prompt.
 *
 * @param portalOrigin - PORTAL_ORIGIN, or undefined when the portal is off
 * @returns The message, `queued`
 * @throws AppError not_found outside scope; whatsapp_not_linked_to_student;
 *   unavailable when the portal is off; portal_account_missing; conflict for a
 *   disconnected number; whatsapp_window_closed
 */
export async function sendUploadLink(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  request: SendRequest & { portalOrigin: string | undefined },
): Promise<InboxMessage> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  if (conversation.studentId === null) {
    throw new AppError(
      'whatsapp_not_linked_to_student',
      'Link this conversation to a student first',
      { logContext: { conversationId: conversation.id } },
    );
  }
  const signInUrl = portalSignInUrl(request.portalOrigin, viewer.actor.orgId);
  if (signInUrl === null) throw new AppError('unavailable', 'The student portal is not set up');
  const account = await findUsablePortalAccount(db, conversation.studentId);
  if (!account) {
    throw new AppError(
      'portal_account_missing',
      'This student has no portal account. Invite them from the Portal tab on their record',
      { logContext: { studentId: conversation.studentId } },
    );
  }
  await loadConnectedChannel(db, conversation.channelAccountId);
  if (!replyWindow(conversation.lastInboundAt, request.now).open) {
    throw windowClosed(conversation.id);
  }
  const message = await queueOutbound(
    db,
    viewer,
    conversation,
    { type: 'text', text: uploadLinkText(signInUrl) },
    request,
  );
  await db.conversation.update({
    where: { id: conversation.id },
    data: { documentReceived: false },
    select: { id: true },
  });
  return message;
}
