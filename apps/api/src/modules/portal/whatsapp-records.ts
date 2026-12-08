import type { PortalWhatsAppMessage, WhatsAppHoldings } from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';

/**
 * A student's WhatsApp records, for their privacy page, their data download
 * and the owner's deletion decision (personal-data.md: the student can see
 * what is held; staff must know what a deletion touches). Only conversations
 * linked to the student count; a conversation still linked to a lead only is
 * not theirs yet.
 */

/** Far above one student's numbers (a phone or two on one or two office numbers). */
const MAX_CONVERSATIONS = 50;
/** The newest messages in the download; `truncated` says when there were more. */
export const MAX_EXPORTED_WHATSAPP_MESSAGES = 1000;

async function conversationIds(db: TenantTransaction, studentId: string) {
  const rows = await db.conversation.findMany({
    where: { studentId },
    orderBy: { id: 'desc' },
    take: MAX_CONVERSATIONS + 1,
    select: { id: true },
  });
  return {
    ids: rows.slice(0, MAX_CONVERSATIONS).map((row) => row.id),
    cut: rows.length > MAX_CONVERSATIONS,
  };
}

/**
 * @param studentId - From the portal session, or a student already loaded in scope
 * @returns How many conversations, messages, internal notes and AI suggestions are held
 */
export async function countWhatsAppHoldings(
  db: TenantTransaction,
  studentId: string,
): Promise<WhatsAppHoldings> {
  const { ids } = await conversationIds(db, studentId);
  if (ids.length === 0) {
    return { conversations: 0, messages: 0, notes: 0, suggestions: 0 };
  }
  const inConversations = { where: { conversationId: { in: ids } } };
  return {
    conversations: ids.length,
    messages: await db.message.count(inConversations),
    notes: await db.conversationNote.count(inConversations),
    suggestions: await db.inboxSuggestion.count({ where: { studentId } }),
  };
}

/**
 * The student's WhatsApp messages for their data download: direction, time,
 * type and text, newest first. No IDs from Meta, no staff names.
 *
 * @param studentId - From the portal session
 */
export async function listWhatsAppMessagesForExport(
  db: TenantTransaction,
  studentId: string,
): Promise<{ items: PortalWhatsAppMessage[]; truncated: boolean }> {
  const { ids, cut } = await conversationIds(db, studentId);
  if (ids.length === 0) return { items: [], truncated: false };
  const rows = await db.message.findMany({
    where: { conversationId: { in: ids } },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take: MAX_EXPORTED_WHATSAPP_MESSAGES + 1,
    select: { direction: true, sentAt: true, type: true, text: true },
  });
  return {
    items: rows.slice(0, MAX_EXPORTED_WHATSAPP_MESSAGES).map((row) => ({
      direction: row.direction,
      sentAt: row.sentAt.toISOString(),
      type: row.type,
      text: row.text,
    })),
    truncated: cut || rows.length > MAX_EXPORTED_WHATSAPP_MESSAGES,
  };
}
