import type { HeldMessage, HeldMessageChangeResult, HeldMessagesQuery } from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob } from '../../platform/jobs';
import { loadMemberNames } from '../members';
import { conversationScope, loadVisibleConversation, type InboxViewer } from './inbox-scope';
import { CONTACT_FIELDS, loadConversationContacts } from './inbox.service';
import { MESSAGE_VIEW_FIELDS, toInboxMessage } from './message-view';
import { WHATSAPP_SEND_JOB } from './messaging-job-kinds';
import { replyWindow } from './reply-window';
import {
  assertTemplatesAllowed,
  loadConnectedChannel,
  TEMPLATE_NOT_APPROVED,
  windowClosed,
} from './send.service';

/**
 * Held sends (founder, 10 December 2026). A send queued before the organisation
 * was suspended is marked `held` by the send job after the restore, never sent
 * on its own. A person who may reply in that conversation sends it, under the
 * same rules as a new send (connected number, 24-hour window, opt-in, an
 * approved template), or cancels it. Both are audited by the route.
 */

const ALREADY_DECIDED = 'This message was already sent again or cancelled';

/**
 * Held sends in the conversations the person may see, oldest first. A page is
 * read, then cut to those conversations, so a page can hold fewer than `limit`
 * items while `nextCursor` is set. Held sends are few: only what was queued in
 * the moments before a suspension.
 *
 * @returns One page, with the next cursor (the last message read) or null
 */
export async function listHeldMessages(
  db: TenantTransaction,
  viewer: InboxViewer,
  query: HeldMessagesQuery,
): Promise<{ items: HeldMessage[]; nextCursor: string | null }> {
  const rows = await db.message.findMany({
    where: {
      deliveryState: 'held',
      direction: 'outbound',
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    },
    orderBy: { id: 'asc' },
    take: query.limit + 1,
    select: { ...MESSAGE_VIEW_FIELDS, conversationId: true },
  });
  const pageRows = rows.slice(0, query.limit);
  const conversationIds = [...new Set(pageRows.map((row) => row.conversationId))];
  // The same scope and the same contact naming as the conversation list.
  const visible = await db.conversation.findMany({
    where: { AND: [{ id: { in: conversationIds } }, await conversationScope(db, viewer)] },
    select: CONTACT_FIELDS,
  });
  const contacts = await loadConversationContacts(db, visible);
  const shown = pageRows.flatMap((row) => {
    const contact = contacts.get(row.conversationId);
    return contact ? [{ row, contact }] : [];
  });
  const members = await loadMemberNames(
    db,
    shown.map(({ row }) => row.sentByMemberId),
  );
  const last = pageRows.at(-1);
  return {
    items: shown.map(({ row, contact }) => ({
      conversationId: row.conversationId,
      ...contact,
      message: toInboxMessage(row, members),
    })),
    nextCursor: rows.length > query.limit && last ? last.id : null,
  };
}

async function loadHeld(db: TenantTransaction, viewer: InboxViewer, messageId: string) {
  const message = await db.message.findFirst({
    where: { id: messageId, direction: 'outbound', deliveryState: 'held' },
    select: {
      id: true,
      conversationId: true,
      type: true,
      templateName: true,
      templateLanguage: true,
    },
  });
  if (!message) throw notFound('Message', { messageId });
  const conversation = await loadVisibleConversation(db, viewer, message.conversationId);
  return { message, conversation };
}

/** Moves a held message on, only while it is still held: two people at once get a conflict. */
async function leaveHeld(
  db: TenantTransaction,
  messageId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const moved = await db.message.updateMany({
    where: { id: messageId, deliveryState: 'held' },
    data,
  });
  if (moved.count !== 1) {
    throw new AppError('conflict', ALREADY_DECIDED, { logContext: { messageId } });
  }
}

async function assertTemplateStillApproved(
  db: TenantTransaction,
  wabaId: string,
  message: { id: string; templateName: string | null; templateLanguage: string | null },
): Promise<void> {
  const template = await db.messageTemplate.findFirst({
    where: {
      wabaId,
      name: message.templateName ?? '',
      language: message.templateLanguage ?? '',
      status: 'approved',
    },
    select: { id: true },
  });
  if (template) return;
  throw new AppError('conflict', TEMPLATE_NOT_APPROVED, { logContext: { messageId: message.id } });
}

/**
 * Sends a held message now: back to `queued`, dated now, under the name of the
 * person who pressed send, with a new send job.
 *
 * @returns The message and its new state
 * @throws AppError not_found for a message that is not held or not in the person's scope;
 *   conflict for a disconnected number, a template no longer approved, or a message
 *   another person already sent or cancelled; whatsapp_window_closed; whatsapp_opt_in_missing
 */
export async function sendHeldMessage(
  db: TenantTransaction,
  viewer: InboxViewer,
  messageId: string,
  request: { now: Date; requestId: string },
): Promise<HeldMessageChangeResult> {
  const { message, conversation } = await loadHeld(db, viewer, messageId);
  const channel = await loadConnectedChannel(db, conversation.channelAccountId);
  if (message.type === 'template') {
    assertTemplatesAllowed(conversation, request.now);
    await assertTemplateStillApproved(db, channel.wabaId, message);
  } else if (!replyWindow(conversation.lastInboundAt, request.now).open) {
    throw windowClosed(conversation.id);
  }
  await leaveHeld(db, message.id, {
    deliveryState: 'queued',
    sentAt: request.now,
    deliveryUpdatedAt: request.now,
    sentByMemberId: viewer.memberId,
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
  return { messageId: message.id, deliveryState: 'queued' };
}

/**
 * Cancels a held message. Final: it is never sent.
 *
 * @returns The message and its new state
 * @throws AppError not_found for a message that is not held or not in the person's scope;
 *   conflict for a message another person already sent or cancelled
 */
export async function cancelHeldMessage(
  db: TenantTransaction,
  viewer: InboxViewer,
  messageId: string,
  now: Date,
): Promise<HeldMessageChangeResult> {
  const { message } = await loadHeld(db, viewer, messageId);
  await leaveHeld(db, message.id, { deliveryState: 'cancelled', deliveryUpdatedAt: now });
  return { messageId: message.id, deliveryState: 'cancelled' };
}
