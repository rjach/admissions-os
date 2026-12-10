import type {
  Conversation,
  ConversationContact,
  ConversationListItem,
  ConversationListQuery,
  ConversationSearchBody,
  InboxAssistanceBlock,
  InboxMessage,
  InboxPageQuery,
  UploadLinkBlock,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { assertIdCursor, literalPattern } from '../students';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { decodeTimeCursor, encodeTimeCursor } from './inbox-cursor';
import {
  conversationScope,
  loadVisibleConversation,
  UNASSIGNED,
  type ConversationWhere,
  type InboxViewer,
} from './inbox-scope';
import { replyWindow, templatesAllowed } from './reply-window';
import { toInboxMessage, MESSAGE_VIEW_FIELDS } from './message-view';

/**
 * Reading the WhatsApp inbox (`/inbox`): the list, one conversation, its
 * messages and notes, and marking it read. Every read goes through the
 * person's scope (inbox-scope.ts).
 */

/** The opt-in history shown on a conversation, newest first. */
const MAX_OPT_IN_HISTORY_SHOWN = 20;

interface Page<TItem> {
  items: TItem[];
  nextCursor: string | null;
}

const LIST_FIELDS = {
  id: true,
  status: true,
  contactPhone: true,
  profileName: true,
  leadId: true,
  studentId: true,
  assignedMemberId: true,
  unreadCount: true,
  lastMessageAt: true,
  lastInboundAt: true,
  documentReceived: true,
  lastInboundType: true,
  awaitingReply: true,
} as const;

interface ListRow {
  id: string;
  status: 'open' | 'closed';
  contactPhone: string;
  profileName: string | null;
  leadId: string | null;
  studentId: string | null;
  assignedMemberId: string | null;
  unreadCount: number;
  lastMessageAt: Date;
  lastInboundAt: Date | null;
  documentReceived: boolean;
  lastInboundType: ConversationListItem['lastInboundType'];
  awaitingReply: boolean;
}

/** Names on the linked records, by ID, loaded in one query per kind. */
interface LinkNames {
  students: ReadonlyMap<string, string>;
  leads: ReadonlyMap<string, string>;
}

async function loadLinkNames(
  db: TenantTransaction,
  rows: readonly Pick<ListRow, 'studentId' | 'leadId'>[],
): Promise<LinkNames> {
  const studentIds = [...new Set(rows.flatMap((row) => (row.studentId ? [row.studentId] : [])))];
  const leadIds = [
    ...new Set(rows.flatMap((row) => (row.studentId === null && row.leadId ? [row.leadId] : []))),
  ];
  const students =
    studentIds.length === 0
      ? []
      : await db.student.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, fullName: true },
        });
  const leads =
    leadIds.length === 0
      ? []
      : await db.lead.findMany({
          where: { id: { in: leadIds } },
          select: { id: true, fullName: true },
        });
  return {
    students: new Map(students.map((row) => [row.id, row.fullName])),
    leads: new Map(leads.map((row) => [row.id, row.fullName])),
  };
}

/** The student when there is one (a converted lead's chat belongs on the student), else the lead. */
function linkOf(row: Pick<ListRow, 'studentId' | 'leadId'>, names: LinkNames) {
  if (row.studentId !== null) {
    const name = names.students.get(row.studentId);
    return name === undefined ? null : { kind: 'student' as const, id: row.studentId, name };
  }
  if (row.leadId !== null) {
    const name = names.leads.get(row.leadId);
    return name === undefined ? null : { kind: 'lead' as const, id: row.leadId, name };
  }
  return null;
}

/** What a conversation must select for `loadConversationContacts`. */
export const CONTACT_FIELDS = {
  id: true,
  contactPhone: true,
  profileName: true,
  leadId: true,
  studentId: true,
} as const;

type ContactRow = Pick<ListRow, 'id' | 'contactPhone' | 'profileName' | 'leadId' | 'studentId'>;

/**
 * The contact of each conversation as the conversation list names it, with
 * the linked records' names read in one query per kind. The rows must
 * already be cut to the conversations the person may see.
 *
 * @param rows - Conversations selected with `CONTACT_FIELDS`
 * @returns The contact by conversation ID
 */
export async function loadConversationContacts(
  db: TenantTransaction,
  rows: readonly ContactRow[],
): Promise<ReadonlyMap<string, ConversationContact>> {
  const links = await loadLinkNames(db, rows);
  return new Map(
    rows.map((row) => [
      row.id,
      { contactPhone: row.contactPhone, profileName: row.profileName, link: linkOf(row, links) },
    ]),
  );
}

function toListItem(
  row: ListRow,
  now: Date,
  links: LinkNames,
  members: MemberNames,
): ConversationListItem {
  const window = replyWindow(row.lastInboundAt, now);
  return {
    id: row.id,
    status: row.status,
    contactPhone: row.contactPhone,
    profileName: row.profileName,
    link: linkOf(row, links),
    assignedTo: memberRef(members, row.assignedMemberId),
    unreadCount: row.unreadCount,
    lastMessageAt: row.lastMessageAt.toISOString(),
    documentReceived: row.documentReceived,
    lastInboundType: row.lastInboundType,
    awaitingReply: row.awaitingReply,
    window: { open: window.open, closesAt: window.closesAt?.toISOString() ?? null },
  };
}

/** A search shorter than this many digits does not look at numbers: too many matches. */
const MIN_NUMBER_SEARCH_DIGITS = 4;
const NON_DIGITS = /\D/g;

function viewFilter(view: ConversationListQuery['view'], memberId: string): ConversationWhere {
  switch (view) {
    case 'mine':
      return { assignedMemberId: memberId };
    case 'unassigned':
      return UNASSIGNED;
    case 'all':
      return {};
    case 'needs_reply':
      return { awaitingReply: true };
  }
}

/**
 * How a page is ordered. Latest activity first for every list but the
 * needs-reply view, which puts the longest wait first.
 */
interface ConversationOrder {
  field: 'lastMessageAt' | 'lastInboundAt';
  direction: 'asc' | 'desc';
}

const LATEST_ACTIVITY: ConversationOrder = { field: 'lastMessageAt', direction: 'desc' };
const LONGEST_WAIT: ConversationOrder = { field: 'lastInboundAt', direction: 'asc' };

function onOrderTime(order: ConversationOrder, condition: Date | { gt: Date } | { lt: Date }) {
  return order.field === 'lastInboundAt'
    ? { lastInboundAt: condition }
    : { lastMessageAt: condition };
}

function afterCursor(
  order: ConversationOrder,
  cursor: string | undefined,
  path: string,
): ConversationWhere[] {
  const position = decodeTimeCursor(cursor, path);
  if (!position) return [];
  const beyond = (value: Date) => (order.direction === 'asc' ? { gt: value } : { lt: value });
  const idBeyond = order.direction === 'asc' ? { gt: position.id } : { lt: position.id };
  return [
    {
      OR: [
        onOrderTime(order, beyond(position.at)),
        { ...onOrderTime(order, position.at), id: idBeyond },
      ],
    },
  ];
}

function orderTimeOf(row: ListRow, order: ConversationOrder): Date {
  // A conversation waiting for a reply always has an inbound time; the fallback keeps the type total.
  return order.field === 'lastInboundAt'
    ? (row.lastInboundAt ?? row.lastMessageAt)
    : row.lastMessageAt;
}

async function pageOfConversations(
  db: TenantTransaction,
  where: ConversationWhere[],
  order: ConversationOrder,
  page: { limit: number },
  now: Date,
): Promise<Page<ConversationListItem>> {
  const rows = await db.conversation.findMany({
    where: { AND: where },
    orderBy: [{ [order.field]: order.direction }, { id: order.direction }],
    take: page.limit + 1,
    select: LIST_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const links = await loadLinkNames(db, pageRows);
  const members = await loadMemberNames(
    db,
    pageRows.map((row) => row.assignedMemberId),
  );
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) => toListItem(row, now, links, members)),
    nextCursor:
      rows.length > page.limit && last ? encodeTimeCursor(orderTimeOf(last, order), last.id) : null,
  };
}

/**
 * One page of the conversations the person may see: latest activity first,
 * or for `needs_reply` the open ones waiting for an answer, longest wait first.
 *
 * @throws AppError invalid_input for a cursor this server did not make
 */
export async function listConversations(
  db: TenantTransaction,
  viewer: InboxViewer,
  query: ConversationListQuery,
  now: Date,
): Promise<Page<ConversationListItem>> {
  const needsReply = query.view === 'needs_reply';
  const order = needsReply ? LONGEST_WAIT : LATEST_ACTIVITY;
  const after = afterCursor(order, query.cursor, 'query.cursor');
  const scope = await conversationScope(db, viewer);
  const status = needsReply ? 'open' : query.status;
  return pageOfConversations(
    db,
    [{ status }, viewFilter(query.view, viewer.memberId), scope, ...after],
    order,
    query,
    now,
  );
}

/**
 * Like listConversations, matching the text as literal characters against the
 * contact's number (at least four digits) and WhatsApp profile name. The same
 * scope. Bounded by the page size; no index serves a substring match, so the
 * scan is over this organisation's conversations only.
 *
 * @throws AppError invalid_input for a cursor this server did not make
 */
export async function searchConversations(
  db: TenantTransaction,
  viewer: InboxViewer,
  body: ConversationSearchBody,
  now: Date,
): Promise<Page<ConversationListItem>> {
  const after = afterCursor(LATEST_ACTIVITY, body.cursor, 'body.cursor');
  const scope = await conversationScope(db, viewer);
  const digits = body.text.replace(NON_DIGITS, '');
  const text: ConversationWhere = {
    OR: [
      { profileName: { contains: literalPattern(body.text), mode: 'insensitive' } },
      ...(digits.length >= MIN_NUMBER_SEARCH_DIGITS ? [{ contactWaId: { contains: digits } }] : []),
    ],
  };
  return pageOfConversations(
    db,
    [...(body.status === undefined ? [] : [{ status: body.status }]), scope, text, ...after],
    LATEST_ACTIVITY,
    body,
    now,
  );
}

/** What the detail view needs from outside this file. */
export interface ConversationReadDependencies {
  now: Date;
  /** PORTAL_ORIGIN, or undefined when the student portal is off. */
  portalOrigin: string | undefined;
  /** Whether AI suggestions are available for the linked student, and if not, why. */
  assistanceFor: (studentId: string | null) => Promise<InboxAssistanceBlock | null>;
}

async function uploadLinkBlock(
  db: TenantTransaction,
  conversation: { studentId: string | null },
  context: { portalOrigin: string | undefined; windowOpen: boolean; connected: boolean },
): Promise<UploadLinkBlock | null> {
  if (conversation.studentId === null) return 'not_linked_to_student';
  if (!context.portalOrigin) return 'portal_off';
  const account = await findUsablePortalAccount(db, conversation.studentId);
  if (!account) return 'portal_account_missing';
  if (!context.connected) return 'number_disconnected';
  if (!context.windowOpen) return 'window_closed';
  return null;
}

/**
 * The student's portal account, when it can still be used to sign in.
 *
 * @param studentId - A student the person reached through the conversation
 */
export async function findUsablePortalAccount(
  db: TenantTransaction,
  studentId: string,
): Promise<{ id: string } | null> {
  return db.portalAccount.findFirst({
    where: { studentId, status: { in: ['invited', 'active'] } },
    select: { id: true },
  });
}

/**
 * One conversation: contact, link, assignment, the 24-hour window computed
 * now, opt-in, the number, and what can be sent.
 *
 * @throws AppError not_found outside the person's scope or organisation
 */
export async function readConversation(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  deps: ConversationReadDependencies,
): Promise<Conversation> {
  const visible = await loadVisibleConversation(db, viewer, conversationId);
  const row = await db.conversation.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      ...LIST_FIELDS,
      channelAccountId: true,
      optInAt: true,
      optInSource: true,
      optInRecordedByMemberId: true,
      optInHistory: true,
      createdAt: true,
    },
  });
  const channel = await db.channelAccount.findUniqueOrThrow({
    where: { id: row.channelAccountId },
    select: { id: true, displayNumber: true, status: true },
  });
  const links = await loadLinkNames(db, [row]);
  const history = row.optInHistory.slice(-MAX_OPT_IN_HISTORY_SHOWN).reverse();
  const members = await loadMemberNames(db, [
    row.assignedMemberId,
    row.optInRecordedByMemberId,
    ...history.map((event) => event.recordedByMemberId),
  ]);
  const window = replyWindow(row.lastInboundAt, deps.now);
  const connected = channel.status === 'connected';
  const uploadBlock = await uploadLinkBlock(db, row, {
    portalOrigin: deps.portalOrigin,
    windowOpen: window.open,
    connected,
  });
  const assistanceBlock = await deps.assistanceFor(row.studentId);
  return {
    ...toListItem(row, deps.now, links, members),
    channel,
    lastInboundAt: row.lastInboundAt?.toISOString() ?? null,
    optIn:
      row.optInAt && row.optInSource
        ? {
            agreedAt: row.optInAt.toISOString(),
            source: row.optInSource,
            recordedBy: memberRef(members, row.optInRecordedByMemberId),
          }
        : null,
    optInHistory: history.flatMap((event) => {
      if (event.kind !== 'opt_in' && event.kind !== 'opt_out') return [];
      return [
        {
          kind: event.kind,
          source: event.source,
          agreedAt: event.agreedAt?.toISOString() ?? null,
          recordedBy: memberRef(members, event.recordedByMemberId),
          recordedAt: event.recordedAt.toISOString(),
        },
      ];
    }),
    textAllowed: connected && window.open,
    templatesAllowed: connected && templatesAllowed(window, row.optInAt),
    uploadLink: { available: uploadBlock === null, blockedBy: uploadBlock },
    assistance: { available: assistanceBlock === null, blockedBy: assistanceBlock },
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * One page of a conversation's messages, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listMessages(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  query: InboxPageQuery,
): Promise<Page<InboxMessage>> {
  const cursor = decodeTimeCursor(query.cursor);
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const rows = await db.message.findMany({
    where: {
      AND: [
        { conversationId: conversation.id },
        ...(cursor
          ? [
              {
                OR: [{ sentAt: { lt: cursor.at } }, { sentAt: cursor.at, id: { lt: cursor.id } }],
              },
            ]
          : []),
      ],
    },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    select: MESSAGE_VIEW_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const members = await loadMemberNames(
    db,
    pageRows.map((row) => row.sentByMemberId),
  );
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) => toInboxMessage(row, members)),
    nextCursor: rows.length > query.limit && last ? encodeTimeCursor(last.sentAt, last.id) : null,
  };
}

/**
 * One page of a conversation's internal notes, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listConversationNotes(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  query: InboxPageQuery,
) {
  assertIdCursor(query.cursor);
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const rows = await db.conversationNote.findMany({
    where: {
      conversationId: conversation.id,
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: { id: true, text: true, authorMemberId: true, createdAt: true },
  });
  const pageRows = rows.slice(0, query.limit);
  const members = await loadMemberNames(
    db,
    pageRows.map((row) => row.authorMemberId),
  );
  return {
    items: pageRows.map((row) => ({
      id: row.id,
      text: row.text,
      author: memberRef(members, row.authorMemberId),
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * Marks a conversation read: its unread count goes to zero.
 *
 * @throws AppError not_found outside scope
 */
export async function markConversationRead(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
): Promise<{ conversationId: string }> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  await db.conversation.update({
    where: { id: conversation.id },
    data: { unreadCount: 0 },
    select: { id: true },
  });
  return { conversationId: conversation.id };
}
