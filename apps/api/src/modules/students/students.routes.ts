import {
  AssignStudentBodySchema,
  ChangeStudentStageBodySchema,
  CreateNoteBodySchema,
  CreateStudentBodySchema,
  NoteChangeResultSchema,
  pageOf,
  RevealedStudentFieldSchema,
  SENSITIVE_STUDENT_FIELDS,
  StudentChangeResultSchema,
  StudentListItemSchema,
  StudentListQuerySchema,
  StudentParamsSchema,
  StudentSchema,
  StudentSearchBodySchema,
  TimelineEntrySchema,
  TimelineQuerySchema,
  UpdateStudentProfileBodySchema,
  type SensitiveStudentField,
} from '@aos/shared';
import type { FieldKey } from '../../platform/field-encryption';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  assignStudent,
  changeStudentStage,
  createStudent,
  listStudents,
  readStudent,
  resolveNewCounsellor,
  revealStudentField,
  searchStudents,
  updateStudentProfile,
} from './students.service';
import { addStudentNote, readStudentTimeline } from './timeline.service';

export interface StudentDependencies {
  /** Seals and opens sensitive fields. */
  fieldKey: FieldKey;
}

const studentResource = (result: { studentId: string }) => ({
  type: 'student',
  id: result.studentId,
});

/** Audit action for reading a field in clear, for example `student.reveal_passport_number`. */
function revealAction(field: SensitiveStudentField): string {
  return `student.reveal_${SENSITIVE_STUDENT_FIELDS[field].replaceAll('-', '_')}`;
}

function revealRoute(field: SensitiveStudentField, fieldKey: FieldKey): RegisteredRoute {
  return tenantRoute({
    // POST, so the read runs in a transaction with its audit event (personal-data.md: audit the reveal).
    method: 'POST',
    url: `/students/:studentId/reveal/${SENSITIVE_STUDENT_FIELDS[field]}`,
    action: 'student.reveal_sensitive',
    // Open while suspended: a read sent as a POST.
    allowedWhileSuspended: true,
    input: { params: StudentParamsSchema },
    output: RevealedStudentFieldSchema,
    audit: { action: revealAction(field), resource: studentResource },
    handler: async ({ db, actor, params }) =>
      revealStudentField(db, actor, await findActorMemberId(db, actor), fieldKey, {
        studentId: params.studentId,
        field,
      }),
  });
}

/**
 * Student routes: list, search, read, create, profile, assignment, stage,
 * reveal of sensitive fields, notes and the timeline.
 *
 * @param dependencies - The field key
 * @returns The routes, for routes.ts
 */
export function studentRoutes(dependencies: StudentDependencies): RegisteredRoute[] {
  const { fieldKey } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/students',
      action: 'student.read',
      input: { query: StudentListQuerySchema },
      output: pageOf(StudentListItemSchema),
      handler: async ({ db, actor, query }) =>
        listStudents(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      // Search text is personal data: it travels in a body, never a URL, and each search is audited.
      method: 'POST',
      url: '/students/search',
      action: 'student.search',
      // Open while suspended, and to a support session: a read sent as a POST.
      allowedWhileSuspended: true,
      allowedForSupport: true,
      input: { body: StudentSearchBodySchema },
      output: pageOf(StudentListItemSchema),
      audit: { action: 'student.search', resource: () => ({ type: 'student', id: 'search' }) },
      handler: async ({ db, actor, body }) =>
        searchStudents(db, actor, await findActorMemberId(db, actor), body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId',
      action: 'student.read',
      input: { params: StudentParamsSchema },
      output: StudentSchema,
      handler: async ({ db, actor, params }) =>
        readStudent(db, actor, await findActorMemberId(db, actor), params.studentId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students',
      action: 'student.create',
      input: { body: CreateStudentBodySchema },
      output: StudentChangeResultSchema,
      audit: { action: 'student.create', resource: studentResource },
      handler: async ({ db, actor, body }) => {
        const actorMemberId = await findActorMemberId(db, actor);
        const counsellorMemberId = await resolveNewCounsellor(
          db,
          actor,
          actorMemberId,
          body.counsellorMemberId,
        );
        return createStudent(db, actor, actorMemberId, fieldKey, { ...body, counsellorMemberId });
      },
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/students/:studentId',
      action: 'student.update',
      input: { params: StudentParamsSchema, body: UpdateStudentProfileBodySchema },
      output: StudentChangeResultSchema,
      audit: { action: 'student.update', resource: studentResource },
      handler: async ({ db, actor, params, body }) =>
        updateStudentProfile(db, actor, await findActorMemberId(db, actor), fieldKey, {
          studentId: params.studentId,
          body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/assign',
      action: 'student.assign',
      input: { params: StudentParamsSchema, body: AssignStudentBodySchema },
      output: StudentChangeResultSchema,
      audit: { action: 'student.assign', resource: studentResource },
      handler: async ({ db, actor, params, body }) =>
        assignStudent(db, actor, await findActorMemberId(db, actor), {
          studentId: params.studentId,
          body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/stage',
      action: 'student.stage_change',
      input: { params: StudentParamsSchema, body: ChangeStudentStageBodySchema },
      output: StudentChangeResultSchema,
      audit: { action: 'student.stage_change', resource: studentResource },
      handler: async ({ db, actor, params, body }) =>
        changeStudentStage(db, actor, await findActorMemberId(db, actor), {
          studentId: params.studentId,
          stage: body.stage,
        }),
    }),
    revealRoute('dateOfBirth', fieldKey),
    revealRoute('passportNumber', fieldKey),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/notes',
      action: 'note.create',
      input: { params: StudentParamsSchema, body: CreateNoteBodySchema },
      output: NoteChangeResultSchema,
      audit: { action: 'note.create', resource: (result) => ({ type: 'note', id: result.noteId }) },
      handler: async ({ db, actor, params, body }) =>
        addStudentNote(db, actor, await findActorMemberId(db, actor), {
          studentId: params.studentId,
          body,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/timeline',
      action: 'student.read',
      input: { params: StudentParamsSchema, query: TimelineQuerySchema },
      output: pageOf(TimelineEntrySchema),
      handler: async ({ db, actor, params, query }) =>
        readStudentTimeline(db, actor, await findActorMemberId(db, actor), {
          studentId: params.studentId,
          page: query,
        }),
    }),
  ];
}
