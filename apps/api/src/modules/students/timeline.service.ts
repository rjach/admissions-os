import {
  type CreateNoteBody,
  type MemberRef,
  type Note,
  type PageQuery,
  type TimelineEntry,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { loadMemberNames, loadMembersByUserId, memberRef, type MemberNames } from '../members';
import { loadVisibleStudent } from './student-scope';
import { assertIdCursor } from './students.service';

const STUDENT_RESOURCE = 'student';
// Stage changes have their own record with the from and to stages, so their
// audit event would only repeat it on the timeline.
const STAGE_CHANGE_ACTION = 'student.stage_change';
const PLATFORM_SUPPORT = 'platform_support';
const SYSTEM = 'system';
const STUDENT = 'student';

/**
 * Adds a note or an advice record to a student. Notes are never edited.
 *
 * @throws AppError not_found outside scope
 */
export async function addStudentNote(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { studentId: string; body: CreateNoteBody },
): Promise<{ noteId: string }> {
  const student = await loadVisibleStudent(db, actor, actorMemberId, change.studentId);
  const note = await db.note.create({
    data: {
      orgId: actor.orgId,
      studentId: student.id,
      leadId: null,
      kind: change.body.kind,
      text: change.body.text,
      authorMemberId: actorMemberId,
    },
    select: { id: true },
  });
  return { noteId: note.id };
}

export const NOTE_FIELDS = {
  id: true,
  kind: true,
  text: true,
  authorMemberId: true,
  createdAt: true,
} as const;

/** The output form of a stored note. */
export function toNote(
  row: { id: string; kind: Note['kind']; text: string; authorMemberId: string; createdAt: Date },
  names: MemberNames,
): Note {
  return {
    id: row.id,
    kind: row.kind,
    text: row.text,
    author: memberRef(names, row.authorMemberId),
    createdAt: row.createdAt.toISOString(),
  };
}

function before(cursor: string | undefined) {
  return cursor ? { id: { lt: cursor } } : {};
}

function memberActor(member: MemberRef | null) {
  return { kind: 'member' as const, member };
}

/** Who an audit event names: a colleague, support (never named), or the system for a colleague. */
function eventActor(
  event: { actorKind: string | null; actorUserId: string; onBehalfOfUserId: string | null },
  byUserId: ReadonlyMap<string, MemberRef>,
) {
  if (event.actorKind === PLATFORM_SUPPORT)
    return { kind: 'platform_support' as const, member: null };
  if (event.actorKind === STUDENT) return { kind: 'student' as const, member: null };
  if (event.actorKind === SYSTEM) {
    const member = event.onBehalfOfUserId ? (byUserId.get(event.onBehalfOfUserId) ?? null) : null;
    return { kind: 'system' as const, member };
  }
  return memberActor(byUserId.get(event.actorUserId) ?? null);
}

/**
 * One page of a student's timeline, newest first: audit events about the
 * student, stage changes, and notes on the student and on the lead it came
 * from. Each source is read newest first with the same cursor and merged;
 * record IDs grow with time, so the ID is the shared order and the cursor.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function readStudentTimeline(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { studentId: string; page: PageQuery },
): Promise<{ items: TimelineEntry[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const student = await loadVisibleStudent(db, actor, actorMemberId, request.studentId);
  const take = page.limit + 1;

  const events = await db.auditEvent.findMany({
    where: {
      resourceType: STUDENT_RESOURCE,
      resourceId: student.id,
      action: { not: STAGE_CHANGE_ACTION },
      ...before(page.cursor),
    },
    orderBy: { id: 'desc' },
    take,
    select: {
      id: true,
      action: true,
      actorUserId: true,
      actorKind: true,
      onBehalfOfUserId: true,
      occurredAt: true,
    },
  });
  const stageChanges = await db.studentStageChange.findMany({
    where: { studentId: student.id, ...before(page.cursor) },
    orderBy: { id: 'desc' },
    take,
    select: { id: true, fromStage: true, toStage: true, changedByMemberId: true, createdAt: true },
  });
  const notes = await db.note.findMany({
    where: {
      OR: [{ studentId: student.id }, ...(student.leadId ? [{ leadId: student.leadId }] : [])],
      ...before(page.cursor),
    },
    orderBy: { id: 'desc' },
    take,
    select: NOTE_FIELDS,
  });

  const byUserId = await loadMembersByUserId(
    db,
    events.flatMap((event) => {
      if (event.actorKind === SYSTEM) return event.onBehalfOfUserId ? [event.onBehalfOfUserId] : [];
      // Support and the student are never members: their IDs name no colleague.
      return event.actorKind === PLATFORM_SUPPORT || event.actorKind === STUDENT
        ? []
        : [event.actorUserId];
    }),
  );
  const names = await loadMemberNames(db, [
    ...stageChanges.map((change) => change.changedByMemberId),
    ...notes.map((note) => note.authorMemberId),
  ]);

  const entries: TimelineEntry[] = [
    ...events.map((event) => ({
      kind: 'event' as const,
      id: event.id,
      at: event.occurredAt.toISOString(),
      action: event.action,
      actor: eventActor(event, byUserId),
    })),
    ...stageChanges.map((change) => ({
      kind: 'stage_change' as const,
      id: change.id,
      at: change.createdAt.toISOString(),
      from: change.fromStage,
      to: change.toStage,
      actor: memberActor(memberRef(names, change.changedByMemberId)),
    })),
    ...notes.map((note) => ({
      kind: 'note' as const,
      id: note.id,
      at: note.createdAt.toISOString(),
      note: toNote(note, names),
    })),
  ];
  // Hex IDs of equal length sort the same as the ObjectIds they encode.
  entries.sort((first, second) => (first.id < second.id ? 1 : first.id > second.id ? -1 : 0));
  const items = entries.slice(0, page.limit);
  return {
    items,
    nextCursor: entries.length > page.limit ? (items.at(-1)?.id ?? null) : null,
  };
}
