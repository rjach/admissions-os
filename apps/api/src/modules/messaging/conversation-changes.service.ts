import {
  can,
  type DocumentHandledBody,
  type LinkConversationBody,
  type RecordOptInBody,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { loadVisibleLead } from '../leads';
import { loadActiveMember, loadMemberNames, memberRef } from '../members';
import { loadVisibleStudent } from '../students';
import { loadVisibleConversation, UNASSIGNED, type InboxViewer } from './inbox-scope';

/**
 * Changing a conversation (area 9, part B): who it is assigned to, internal
 * notes, the lead or student it belongs to, the contact's opt-in, and whether
 * it is open. Each loads the conversation through the person's scope first;
 * the route writes the audit event in the same transaction.
 */

const MANAGER_ROLES = new Set(['owner', 'branch_manager']);

interface ConversationChange {
  conversationId: string;
}

/**
 * Assigns a conversation. The owner and branch managers assign to anyone
 * active who works the inbox, or to nobody; a counsellor may only take an
 * unassigned conversation for themselves.
 *
 * @throws AppError not_found outside scope or for a member not active here;
 *   forbidden for a counsellor assigning anyone else or taking an assigned one;
 *   invalid_input for a member whose role does not work the inbox; conflict when
 *   someone took it at the same moment
 */
export async function assignConversation(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  memberId: string | null,
): Promise<ConversationChange> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  if (!MANAGER_ROLES.has(viewer.actor.role)) {
    if (memberId !== viewer.memberId || conversation.assignedMemberId !== null) {
      throw new AppError('forbidden', 'You can take an unassigned conversation for yourself only', {
        logContext: { conversationId },
      });
    }
    // Conditional on nobody holding it, so two counsellors pressing Take at once get one winner.
    const taken = await db.conversation.updateMany({
      where: { AND: [{ id: conversation.id }, UNASSIGNED] },
      data: { assignedMemberId: viewer.memberId },
    });
    if (taken.count !== 1) {
      throw new AppError('conflict', 'Someone else took this conversation', {
        logContext: { conversationId },
      });
    }
    return { conversationId: conversation.id };
  }
  if (memberId !== null) {
    const member = await loadActiveMember(db, memberId);
    // Documentation officers read conversations by their students, not by assignment.
    if (!can(member.role, 'inbox.update')) {
      throw new AppError('invalid_input', 'This person’s role does not work the inbox', {
        logContext: { memberId },
      });
    }
  }
  await db.conversation.update({
    where: { id: conversation.id },
    data: { assignedMemberId: memberId },
    select: { id: true },
  });
  return { conversationId: conversation.id };
}

/**
 * Adds an internal note. Notes are immutable: a correction is a new note.
 *
 * @returns The note
 * @throws AppError not_found outside scope
 */
export async function addConversationNote(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  text: string,
) {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const note = await db.conversationNote.create({
    data: {
      orgId: viewer.actor.orgId,
      conversationId: conversation.id,
      text,
      authorMemberId: viewer.memberId,
    },
    select: { id: true, text: true, authorMemberId: true, createdAt: true },
  });
  const names = await loadMemberNames(db, [note.authorMemberId]);
  return {
    id: note.id,
    text: note.text,
    author: memberRef(names, note.authorMemberId),
    createdAt: note.createdAt.toISOString(),
  };
}

/**
 * Links a conversation to a student or a lead the person may see, or removes
 * the link. The record is loaded through the tenant client and the person's
 * scope first (multi-tenancy rule 7): an ID from the request is a claim.
 * A student brings its lead along; a lead clears any student.
 *
 * @throws AppError not_found outside scope, for either record
 */
export async function linkConversation(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  body: LinkConversationBody,
): Promise<ConversationChange> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const link = await resolveLink(db, viewer, body);
  await db.conversation.update({
    where: { id: conversation.id },
    data: link,
    select: { id: true },
  });
  return { conversationId: conversation.id };
}

async function resolveLink(
  db: TenantTransaction,
  viewer: InboxViewer,
  body: LinkConversationBody,
): Promise<{ studentId: string | null; leadId: string | null }> {
  switch (body.kind) {
    case 'student': {
      const student = await loadVisibleStudent(db, viewer.actor, viewer.memberId, body.studentId);
      return { studentId: student.id, leadId: student.leadId };
    }
    case 'lead': {
      const lead = await loadVisibleLead(db, viewer.actor, viewer.memberId, body.leadId);
      return { studentId: null, leadId: lead.id };
    }
    case 'none':
      return { studentId: null, leadId: null };
  }
}

/**
 * Records that the contact agreed to template messages: how, and when.
 * Recording again replaces the current state; the history keeps every one.
 *
 * @throws AppError not_found outside scope; invalid_input for a time after now
 */
export async function recordOptIn(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  body: RecordOptInBody,
  now: Date,
): Promise<ConversationChange> {
  const agreedAt = body.agreedAt === undefined ? now : new Date(body.agreedAt);
  if (agreedAt.getTime() > now.getTime()) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'body.agreedAt', message: 'Cannot be later than now' }],
    });
  }
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  await db.conversation.update({
    where: { id: conversation.id },
    data: {
      optInAt: agreedAt,
      optInSource: body.source,
      optInRecordedByMemberId: viewer.memberId,
      optInHistory: {
        push: {
          kind: 'opt_in',
          source: body.source,
          agreedAt,
          recordedByMemberId: viewer.memberId,
          recordedAt: now,
        },
      },
    },
    select: { id: true },
  });
  return { conversationId: conversation.id };
}

/**
 * Records that the contact no longer wants template messages (Meta asks that
 * opt-outs are honoured). Free replies inside the window still work. Appended
 * to the history; the earlier opt-in's source and recorder are kept.
 *
 * @throws AppError not_found outside scope; conflict when no opt-in is recorded
 */
export async function recordOptOut(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  now: Date,
): Promise<ConversationChange> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  if (conversation.optInAt === null) {
    throw new AppError('conflict', 'No opt-in is recorded for this contact', {
      logContext: { conversationId },
    });
  }
  await db.conversation.update({
    where: { id: conversation.id },
    // Only the time is unset, so templates stop. How and by whom it was recorded stay as evidence.
    data: {
      optInAt: { unset: true },
      optInHistory: {
        push: {
          kind: 'opt_out',
          source: null,
          agreedAt: null,
          recordedByMemberId: viewer.memberId,
          recordedAt: now,
        },
      },
    },
    select: { id: true },
  });
  return { conversationId: conversation.id };
}

/**
 * Closes or reopens a conversation. A new message from the contact reopens it too.
 *
 * @throws AppError not_found outside scope; conflict when it is already in that state
 */
export async function setConversationStatus(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  status: 'open' | 'closed',
): Promise<ConversationChange> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const from = status === 'open' ? 'closed' : 'open';
  const changed = await db.conversation.updateMany({
    where: { id: conversation.id, status: from },
    data: { status },
  });
  if (changed.count !== 1) {
    throw new AppError('conflict', `This conversation is already ${status}`, {
      logContext: { conversationId },
    });
  }
  return { conversationId: conversation.id };
}

/**
 * Clears the "a document arrived in chat" prompt without sending the upload
 * link, with the reason when given: the file was not evidence, or the student
 * already uploaded it. Conditional, so a second press is a conflict, not a
 * second record.
 *
 * @throws AppError not_found outside scope; conflict when no document is waiting
 */
export async function markDocumentHandled(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  body: DocumentHandledBody,
  now: Date,
): Promise<ConversationChange> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const cleared = await db.conversation.updateMany({
    where: { id: conversation.id, documentReceived: true },
    data: {
      documentReceived: false,
      documentHandledReason: body.reason ?? null,
      documentHandledByMemberId: viewer.memberId,
      documentHandledAt: now,
    },
  });
  if (cleared.count !== 1) {
    throw new AppError('conflict', 'No document from this contact is waiting', {
      logContext: { conversationId },
    });
  }
  return { conversationId: conversation.id };
}
