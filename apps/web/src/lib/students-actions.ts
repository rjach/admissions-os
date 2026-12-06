import {
  NoteChangeResultSchema,
  RevealedStudentFieldSchema,
  SENSITIVE_STUDENT_FIELDS,
  StudentChangeResultSchema,
  type AssignStudentBody,
  type CreateNoteBody,
  type CreateStudentBody,
  type SensitiveStudentField,
  type StudentStage,
  type UpdateStudentProfileBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes to students. Kept apart from the reads in students-api.ts: route
  loaders import the reads, so they sit in the first download, and the
  changes load only with the screen that makes them.
*/

export function createStudent(body: CreateStudentBody) {
  return apiRequest('/students', StudentChangeResultSchema, { method: 'POST', body });
}

export function updateStudentProfile(studentId: string, body: UpdateStudentProfileBody) {
  return apiRequest(`/students/${segment(studentId)}`, StudentChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

export function assignStudent(studentId: string, body: AssignStudentBody) {
  return apiRequest(`/students/${segment(studentId)}/assign`, StudentChangeResultSchema, {
    method: 'POST',
    body,
  });
}

export function changeStudentStage(studentId: string, stage: StudentStage) {
  return apiRequest(`/students/${segment(studentId)}/stage`, StudentChangeResultSchema, {
    method: 'POST',
    body: { stage },
  });
}

export function addStudentNote(studentId: string, body: CreateNoteBody) {
  return apiRequest(`/students/${segment(studentId)}/notes`, NoteChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/**
 * Reads one sensitive field in clear. Each call is audited by the API and
 * appears on the student's timeline. The value is never cached: it lives only
 * in the mutation that asked for it, and is gone when the person hides it.
 */
export function revealStudentField(studentId: string, field: SensitiveStudentField) {
  return apiRequest(
    `/students/${segment(studentId)}/reveal/${SENSITIVE_STUDENT_FIELDS[field]}`,
    RevealedStudentFieldSchema,
    { method: 'POST', body: {} },
  );
}
