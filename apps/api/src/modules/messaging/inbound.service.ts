import { can, type DeliveryState } from '@aos/shared';
import type { AuditedChange } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { matchOrCreateWhatsAppLeads } from '../leads';
import { phoneKey } from '../students';
import type { InboundMessage, InboundStatus } from './webhook-payload';

/**
 * Writing one WhatsApp delivery into the inbox (workflow 1, Enquiry; area 9).
 * Called by the `whatsapp.inbound` job inside its transaction, in the job's
 * organisation. Nothing here sends anything or reads message text.
 */

/** The connected number the delivery came to. */
export interface InboundChannel {
  id: string;
  /** New leads from this number go to this office. */
  branchId: string;
}

export interface InboundResult {
  messagesCreated: number;
  /** Messages already stored: a replay or a retry. */
  messagesSkipped: number;
  leadsCreated: number;
  conversationsCreated: number;
  /** One per created lead and per created message, for the job to write. */
  audit: AuditedChange[];
}

const DOCUMENT_TYPES = new Set<InboundMessage['type']>(['document', 'image']);
/** More students than share one sponsor's phone; past it the sender is ambiguous anyway. */
const MAX_SPONSOR_MATCHES = 20;
const OUTBOUND = 'outbound';

/** Who a sender is in this organisation, by their number. */
interface ContactLink {
  leadId: string | null;
  studentId: string | null;
  createdLeadId: string | null;
}

function uniqueBy<TItem>(items: readonly TItem[], key: (item: TItem) => string): TItem[] {
  const seen = new Map<string, TItem>();
  for (const item of items) if (!seen.has(key(item))) seen.set(key(item), item);
  return [...seen.values()];
}

function contactPhone(waId: string): string {
  return `+${waId}`;
}

/** Students whose portal profile lists a sponsor with one of these numbers, by number. */
async function studentsBySponsorKey(
  db: TenantTransaction,
  keys: readonly string[],
): Promise<Map<string, string[]>> {
  const byKey = new Map<string, string[]>();
  if (keys.length === 0) return byKey;
  const wanted = new Set(keys);
  const profiles = await db.studentProfile.findMany({
    where: { sponsors: { some: { phoneKey: { in: [...keys] } } } },
    take: MAX_SPONSOR_MATCHES,
    select: { studentId: true, sponsors: true },
  });
  for (const profile of profiles) {
    const matched = new Set(
      profile.sponsors.flatMap((sponsor) =>
        sponsor.phoneKey && wanted.has(sponsor.phoneKey) ? [sponsor.phoneKey] : [],
      ),
    );
    for (const key of matched) byKey.set(key, [...(byKey.get(key) ?? []), profile.studentId]);
  }
  return byKey;
}

/**
 * Links each new sender to a student or a lead by number: the student's own
 * number first, then a sponsor's number on a student's portal profile. Exactly
 * one student: that student. More than one (siblings sharing a parent's
 * phone): nobody, and no lead is made, because any choice could put one
 * student's chat on another's record; staff link it. None: the lead with the
 * number, created if needed.
 */
async function linkSenders(
  db: TenantTransaction,
  orgId: string,
  channel: InboundChannel,
  senders: readonly { waId: string; profileName: string | null }[],
): Promise<Map<string, ContactLink>> {
  const keys = senders.map((sender) => phoneKey(contactPhone(sender.waId)));
  const students = await db.student.findMany({
    where: { phoneKey: { in: keys } },
    select: { id: true, phoneKey: true },
  });
  const studentsByKey = new Map<string, string[]>();
  for (const student of students) {
    studentsByKey.set(student.phoneKey, [
      ...(studentsByKey.get(student.phoneKey) ?? []),
      student.id,
    ]);
  }
  const sponsorsByKey = await studentsBySponsorKey(
    db,
    keys.filter((key) => !studentsByKey.has(key)),
  );
  for (const [key, studentIds] of sponsorsByKey) studentsByKey.set(key, studentIds);
  const needLead = senders.filter(
    (sender) => !studentsByKey.has(phoneKey(contactPhone(sender.waId))),
  );
  const leads = await matchOrCreateWhatsAppLeads(
    db,
    orgId,
    channel.branchId,
    needLead.map((sender) => ({
      phone: contactPhone(sender.waId),
      profileName: sender.profileName,
    })),
  );
  const links = new Map<string, ContactLink>();
  for (const sender of senders) {
    const key = phoneKey(contactPhone(sender.waId));
    const studentIds = studentsByKey.get(key);
    if (studentIds) {
      const only = studentIds.length === 1 ? (studentIds[0] ?? null) : null;
      links.set(sender.waId, { leadId: null, studentId: only, createdLeadId: null });
      continue;
    }
    const lead = leads.get(key);
    links.set(sender.waId, {
      leadId: lead?.leadId ?? null,
      studentId: lead?.studentId ?? null,
      createdLeadId: lead?.created ? lead.leadId : null,
    });
  }
  return links;
}

/**
 * Who a new conversation goes to: the counsellor of the linked student, else
 * the owner of the linked lead, when that person is an active member whose
 * role is assigned conversations. Anyone else, or nobody: unassigned, so the
 * office sees it in "unassigned". Three queries whatever the number of senders.
 */
async function assigneesFor(
  db: TenantTransaction,
  links: ReadonlyMap<string, ContactLink>,
): Promise<Map<string, string>> {
  const studentIds = [...new Set([...links.values()].flatMap((link) => link.studentId ?? []))];
  const leadIds = [
    ...new Set(
      [...links.values()].flatMap((link) => (link.studentId === null ? (link.leadId ?? []) : [])),
    ),
  ];
  const students =
    studentIds.length === 0
      ? []
      : await db.student.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, counsellorMemberId: true },
        });
  const leads =
    leadIds.length === 0
      ? []
      : await db.lead.findMany({
          where: { id: { in: leadIds } },
          select: { id: true, ownerMemberId: true },
        });
  const counsellorOf = new Map(students.map((row) => [row.id, row.counsellorMemberId]));
  const ownerOf = new Map(leads.map((row) => [row.id, row.ownerMemberId]));
  const candidates = new Map<string, string>();
  for (const [waId, link] of links) {
    const memberId =
      link.studentId !== null
        ? counsellorOf.get(link.studentId)
        : link.leadId !== null
          ? ownerOf.get(link.leadId)
          : null;
    if (memberId) candidates.set(waId, memberId);
  }
  if (candidates.size === 0) return candidates;
  const members = await db.membership.findMany({
    where: { id: { in: [...new Set(candidates.values())] }, status: 'active' },
    select: { id: true, role: true },
  });
  // The same rule as assigning by hand: a role that is assigned conversations.
  const eligible = new Set(
    members.filter((member) => can(member.role, 'inbox.update')).map((member) => member.id),
  );
  return new Map([...candidates].filter(([, memberId]) => eligible.has(memberId)));
}

interface ConversationRow {
  id: string;
  contactWaId: string;
  lastInboundAt: Date | null;
  lastMessageAt: Date;
}

const CONVERSATION_FIELDS = {
  id: true,
  contactWaId: true,
  lastInboundAt: true,
  lastMessageAt: true,
} as const;

async function conversationsFor(
  db: TenantTransaction,
  orgId: string,
  channel: InboundChannel,
  messages: readonly InboundMessage[],
  now: Date,
): Promise<{ bySender: Map<string, ConversationRow>; created: number; createdLeadIds: string[] }> {
  const senders = uniqueBy(messages, (message) => message.fromWaId).map((message) => ({
    waId: message.fromWaId,
    profileName: message.profileName,
  }));
  const waIds = senders.map((sender) => sender.waId);
  const existing = await db.conversation.findMany({
    where: { channelAccountId: channel.id, contactWaId: { in: waIds } },
    select: CONVERSATION_FIELDS,
  });
  const bySender = new Map(existing.map((row) => [row.contactWaId, row]));
  const newSenders = senders.filter((sender) => !bySender.has(sender.waId));
  if (newSenders.length === 0) return { bySender, created: 0, createdLeadIds: [] };

  const links = await linkSenders(db, orgId, channel, newSenders);
  const assignees = await assigneesFor(db, links);
  await db.conversation.createMany({
    data: newSenders.map((sender) => {
      const link = links.get(sender.waId);
      return {
        orgId,
        channelAccountId: channel.id,
        contactWaId: sender.waId,
        contactPhone: contactPhone(sender.waId),
        profileName: sender.profileName,
        leadId: link?.leadId ?? null,
        studentId: link?.studentId ?? null,
        assignedMemberId: assignees.get(sender.waId) ?? null,
        lastMessageAt: now,
        status: 'open' as const,
        unreadCount: 0,
        documentReceived: false,
        awaitingReply: true,
      };
    }),
  });
  const created = await db.conversation.findMany({
    where: {
      channelAccountId: channel.id,
      contactWaId: { in: newSenders.map((sender) => sender.waId) },
    },
    select: CONVERSATION_FIELDS,
  });
  for (const row of created) bySender.set(row.contactWaId, row);
  const createdLeadIds = [...links.values()].flatMap((link) =>
    link.createdLeadId ? [link.createdLeadId] : [],
  );
  return { bySender, created: created.length, createdLeadIds };
}

function conversationIdOf(bySender: Map<string, ConversationRow>, waId: string): string {
  const conversation = bySender.get(waId);
  // Every sender had a conversation found or created above; anything else is a bug.
  if (!conversation) throw new Error('A WhatsApp sender has no conversation after creation.');
  return conversation.id;
}

function latest(dates: readonly (Date | null)[]): Date | null {
  return dates.reduce<Date | null>(
    (best, date) => (date !== null && (best === null || date > best) ? date : best),
    null,
  );
}

async function updateConversations(
  db: TenantTransaction,
  bySender: Map<string, ConversationRow>,
  messages: readonly InboundMessage[],
): Promise<void> {
  // One update per sender in the delivery (usually one): each conversation gets its own
  // counts and times, which one updateMany cannot express.
  for (const [waId, conversation] of bySender) {
    const own = messages.filter((message) => message.fromWaId === waId);
    if (own.length === 0) continue;
    const newest = latest(own.map((message) => new Date(message.sentAt)));
    const profileName = own.findLast((message) => message.profileName !== null)?.profileName;
    const newestOwn = own.reduce<InboundMessage | undefined>(
      (best, message) => (best === undefined || message.sentAt >= best.sentAt ? message : best),
      undefined,
    );
    // A late, older delivery does not replace the type of a newer message already stored.
    const isNewest =
      newestOwn !== undefined &&
      (conversation.lastInboundAt === null ||
        new Date(newestOwn.sentAt) >= conversation.lastInboundAt);
    await db.conversation.update({
      where: { id: conversation.id },
      data: {
        unreadCount: { increment: own.length },
        lastInboundAt: latest([conversation.lastInboundAt, newest]),
        lastMessageAt: latest([conversation.lastMessageAt, newest]) ?? conversation.lastMessageAt,
        status: 'open',
        ...(own.some((message) => DOCUMENT_TYPES.has(message.type))
          ? { documentReceived: true }
          : {}),
        ...(profileName ? { profileName } : {}),
        ...(isNewest ? { lastInboundType: newestOwn.type } : {}),
        // A late delivery older than a reply already sent does not reopen the wait.
        ...(newest !== null && newest >= conversation.lastMessageAt ? { awaitingReply: true } : {}),
      },
      select: { id: true },
    });
  }
}

/**
 * Writes a delivery's messages: links each new sender to a student or lead,
 * opens a conversation per sender, stores each message not seen before, and
 * raises the unread count, the 24-hour window and the document flag.
 *
 * @param db - The tenant client in the job's transaction
 * @param orgId - The job's organisation
 * @param channel - The connected number
 * @param messages - From the opened batch
 * @param now - The job's time, for a new conversation's order before its first message time
 * @returns Counts and the audit changes
 */
export async function recordInboundMessages(
  db: TenantTransaction,
  orgId: string,
  channel: InboundChannel,
  messages: readonly InboundMessage[],
  now: Date,
): Promise<InboundResult> {
  const unique = uniqueBy(messages, (message) => message.metaMessageId);
  const empty: InboundResult = {
    messagesCreated: 0,
    messagesSkipped: messages.length,
    leadsCreated: 0,
    conversationsCreated: 0,
    audit: [],
  };
  if (unique.length === 0) return empty;
  const stored = await db.message.findMany({
    where: { metaMessageId: { in: unique.map((message) => message.metaMessageId) } },
    select: { metaMessageId: true },
  });
  const storedIds = new Set(stored.map((row) => row.metaMessageId));
  const fresh = unique.filter((message) => !storedIds.has(message.metaMessageId));
  if (fresh.length === 0) return empty;

  const conversations = await conversationsFor(db, orgId, channel, fresh, now);
  await db.message.createMany({
    data: fresh.map((message) => ({
      orgId,
      conversationId: conversationIdOf(conversations.bySender, message.fromWaId),
      direction: 'inbound' as const,
      type: message.type,
      text: message.text,
      metaMessageId: message.metaMessageId,
      sentAt: new Date(message.sentAt),
      mediaMimeType: message.mediaMimeType,
      mediaSizeBytes: message.mediaSizeBytes,
    })),
  });
  await updateConversations(db, conversations.bySender, fresh);
  const created = await db.message.findMany({
    where: { metaMessageId: { in: fresh.map((message) => message.metaMessageId) } },
    select: { id: true },
  });
  return {
    messagesCreated: fresh.length,
    messagesSkipped: messages.length - fresh.length,
    leadsCreated: conversations.createdLeadIds.length,
    conversationsCreated: conversations.created,
    audit: [
      ...conversations.createdLeadIds.map((leadId) => ({
        action: 'lead.whatsapp_enquiry',
        resourceType: 'lead',
        resourceId: leadId,
      })),
      ...created.map((message) => ({
        action: 'whatsapp_message.receive',
        resourceType: 'message',
        resourceId: message.id,
      })),
    ],
  };
}

/** The states a message may move to each state from. Forward only; `sent` is where we start. */
const EARLIER_STATES: Record<DeliveryState, readonly DeliveryState[]> = {
  // Set by the send job alone, never by a status from Meta.
  queued: [],
  sent: [],
  delivered: ['sent'],
  read: ['sent', 'delivered'],
  failed: ['sent', 'delivered'],
  // Set by the send job and by a person after a suspension, never by a status from Meta.
  held: [],
  cancelled: [],
};
/** Applied in this order, so a delivery holding both delivered and read ends at read. */
const FORWARD_ORDER: readonly DeliveryState[] = ['delivered', 'read'];

/**
 * Applies delivery statuses to messages we sent. Forward only, so a replayed
 * or late status changes nothing. Statuses for messages we did not send
 * through the API (unknown IDs) are ignored.
 *
 * @param db - The tenant client in the job's transaction
 * @param statuses - From the opened batch
 * @param now - When the change was recorded
 * @returns How many messages changed
 */
export async function applyDeliveryStatuses(
  db: TenantTransaction,
  statuses: readonly InboundStatus[],
  now: Date,
): Promise<number> {
  let changed = 0;
  for (const state of FORWARD_ORDER) {
    const ids = statuses
      .filter((status) => status.state === state)
      .map((status) => status.metaMessageId);
    if (ids.length === 0) continue;
    const result = await db.message.updateMany({
      where: {
        metaMessageId: { in: ids },
        direction: OUTBOUND,
        deliveryState: { in: [...EARLIER_STATES[state]] },
      },
      data: { deliveryState: state, deliveryUpdatedAt: now },
    });
    changed += result.count;
  }
  // Failures carry their own error code each; they are rare, so one write each.
  for (const failure of statuses.filter((status) => status.state === 'failed')) {
    const result = await db.message.updateMany({
      where: {
        metaMessageId: failure.metaMessageId,
        direction: OUTBOUND,
        deliveryState: { in: [...EARLIER_STATES.failed] },
      },
      data: {
        deliveryState: 'failed',
        deliveryErrorCode: failure.errorCode,
        deliveryUpdatedAt: now,
      },
    });
    changed += result.count;
  }
  return changed;
}
