import {
  can,
  canMoveStage,
  DESTINATION_COUNTRIES,
  gatesForMove,
  nextStages,
  ObjectIdSchema,
  STUDENT_STAGE_MACHINE,
  type AssignStudentBody,
  type CreateStudentBody,
  type SensitiveStudentField,
  type Student,
  type StudentListItem,
  type StudentListQuery,
  type StudentSearchBody,
  type StudentStage,
  type UpdateStudentProfileBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import { AppError, notFound } from '../../platform/errors';
import {
  COUNSELLOR_ROLES,
  DOCUMENTATION_OFFICER_ROLES,
  loadActiveMember,
  loadMemberNames,
  memberRef,
  type MemberNames,
} from '../members';
import { assertUsableBranch } from '../organisation';
import { phoneKey } from './phone-key';
import { assertGatesPassed } from './student-gates';
import { copyScopeToApplications } from './application-scope-copy';
import { loadVisibleStudent, studentScope, type StudentWhere } from './student-scope';

const STUDENT_MODEL = 'Student';
/** A search shorter than this many digits does not look at phone numbers: too many matches. */
const MIN_PHONE_SEARCH_DIGITS = 4;
const NON_DIGITS = /\D/g;
const PATTERN_CHARACTERS = /[.*+?^${}()|[\]\\/]/g;
const MANAGER_ROLES = ['owner', 'branch_manager'] as const;

export type Destination = (typeof DESTINATION_COUNTRIES)[number];

/** Narrows a stored country code to a served destination. Anything else reads as not set. */
export function asDestination(value: string | null): Destination | null {
  return DESTINATION_COUNTRIES.find((country) => country === value) ?? null;
}

/**
 * Refuses a cursor that is not a record ID, without echoing it.
 *
 * @param cursor - From the request
 * @param path - Where it came from, for the error
 * @throws AppError invalid_input
 */
export function assertIdCursor(cursor: string | undefined, path = 'query.cursor'): void {
  if (cursor !== undefined && !ObjectIdSchema.safeParse(cursor).success) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path, message: 'Expected a cursor from a previous page' }],
    });
  }
}

export const STUDENT_LIST_FIELDS = {
  id: true,
  fullName: true,
  stage: true,
  branchId: true,
  counsellorMemberId: true,
  intake: true,
  destinationCountry: true,
  updatedAt: true,
} as const;

interface StudentListRow {
  id: string;
  fullName: string;
  stage: StudentStage;
  branchId: string;
  counsellorMemberId: string | null;
  intake: string | null;
  destinationCountry: string | null;
  updatedAt: Date;
}

/**
 * The list form of a student, with the counsellor's name.
 *
 * @param names - From loadMemberNames, for the counsellors of these rows
 */
export function toStudentListItem(row: StudentListRow, names: MemberNames): StudentListItem {
  return {
    id: row.id,
    fullName: row.fullName,
    stage: row.stage,
    branchId: row.branchId,
    counsellor: memberRef(names, row.counsellorMemberId),
    intake: row.intake,
    destinationCountry: asDestination(row.destinationCountry),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type StudentFilters = Omit<StudentListQuery, 'cursor' | 'limit'>;

function filterWhere(filters: StudentFilters): StudentWhere {
  return {
    ...(filters.stage === undefined ? {} : { stage: filters.stage }),
    ...(filters.intake === undefined ? {} : { intake: filters.intake }),
    ...(filters.branchId === undefined ? {} : { branchId: filters.branchId }),
    ...(filters.destinationCountry === undefined
      ? {}
      : { destinationCountry: filters.destinationCountry }),
    ...(filters.counsellorMemberId === undefined
      ? {}
      : { counsellorMemberId: filters.counsellorMemberId }),
  };
}

/**
 * Prisma sends `contains` to MongoDB as a regular expression without escaping
 * it (found by students.int.test.ts). Search text is escaped so it matches
 * only as literal text and cannot be a slow or broken pattern.
 *
 * @param text - What the person typed
 * @returns The text with every pattern character escaped
 */
export function literalPattern(text: string): string {
  return text.replace(PATTERN_CHARACTERS, String.raw`\$&`);
}

/**
 * The conditions a name, email or phone search matches on, for any record
 * with `fullName`, `email` and `phoneKey` (students and leads). Combine with OR.
 *
 * @param text - What the person typed
 * @returns One condition per field the text can match
 */
export function contactSearchConditions(text: string) {
  const digits = text.replace(NON_DIGITS, '');
  return [
    { fullName: { contains: literalPattern(text), mode: 'insensitive' as const } },
    // Emails are stored lower-cased (EmailSchema).
    { email: { contains: literalPattern(text.toLowerCase()) } },
    ...(digits.length >= MIN_PHONE_SEARCH_DIGITS ? [{ phoneKey: { contains: digits } }] : []),
  ];
}

function searchWhere(text: string): StudentWhere {
  return { OR: contactSearchConditions(text) };
}

interface StudentPage {
  items: StudentListItem[];
  nextCursor: string | null;
}

async function pageOfStudents(
  db: TenantTransaction,
  where: StudentWhere[],
  page: { cursor?: string | undefined; limit: number },
): Promise<StudentPage> {
  const rows = await db.student.findMany({
    where: { AND: [...where, ...(page.cursor ? [{ id: { lt: page.cursor } }] : [])] },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: STUDENT_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.counsellorMemberId),
  );
  return {
    items: pageRows.map((row) => toStudentListItem(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * One page of the students the person may see, newest first, filtered by
 * stage, intake, counsellor, branch and destination.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listStudents(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: StudentListQuery,
): Promise<StudentPage> {
  assertIdCursor(query.cursor);
  return pageOfStudents(db, [studentScope(actor, actorMemberId), filterWhere(query)], query);
}

/**
 * Like listStudents, matching the text against name, email and phone.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function searchStudents(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  body: StudentSearchBody,
): Promise<StudentPage> {
  assertIdCursor(body.cursor, 'body.cursor');
  return pageOfStudents(
    db,
    [studentScope(actor, actorMemberId), filterWhere(body), searchWhere(body.text)],
    body,
  );
}

/**
 * One student's overview and profile. Sensitive fields are masked: the
 * response says only whether each is recorded.
 *
 * @throws AppError not_found outside the person's scope or organisation
 */
export async function readStudent(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  studentId: string,
): Promise<Student> {
  const visible = await loadVisibleStudent(db, actor, actorMemberId, studentId);
  const row = await db.student.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      ...STUDENT_LIST_FIELDS,
      phone: true,
      email: true,
      preferredLanguage: true,
      levelSought: true,
      documentationOfficerMemberId: true,
      leadId: true,
      createdAt: true,
      dateOfBirthSealed: true,
      passportNumberSealed: true,
    },
  });
  const names = await loadMemberNames(db, [
    row.counsellorMemberId,
    row.documentationOfficerMemberId,
  ]);
  return {
    ...toStudentListItem(row, names),
    phone: row.phone,
    email: row.email,
    preferredLanguage: row.preferredLanguage,
    levelSought: row.levelSought,
    documentationOfficer: memberRef(names, row.documentationOfficerMemberId),
    leadId: row.leadId,
    createdAt: row.createdAt.toISOString(),
    sensitive: {
      dateOfBirth: { isSet: row.dateOfBirthSealed !== null },
      passportNumber: { isSet: row.passportNumberSealed !== null },
    },
    nextStages: nextStages(STUDENT_STAGE_MACHINE, row.stage, actor.role),
  };
}

function sealed(
  fieldKey: FieldKey,
  orgId: string,
  field: SensitiveStudentField,
  value: string,
): string {
  return sealField(fieldKey, value, { orgId, model: STUDENT_MODEL, field });
}

/**
 * Who counsels a new student: the one asked for, or the creator if they are a
 * counsellor. Naming someone else is an assignment, which only managers make.
 *
 * @throws AppError forbidden when a non-manager names someone else; not_found or
 *   invalid_input for a member who cannot counsel
 */
export async function resolveNewCounsellor(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  requested: string | undefined,
): Promise<string | null> {
  if (requested === undefined) return actor.role === 'counsellor' ? actorMemberId : null;
  if (requested !== actorMemberId && !can(actor.role, 'student.assign')) {
    throw new AppError('forbidden', 'Only a manager can assign a student to someone else');
  }
  const counsellor = await loadActiveMember(db, requested, COUNSELLOR_ROLES);
  return counsellor.id;
}

export interface NewStudent extends Omit<CreateStudentBody, 'counsellorMemberId'> {
  counsellorMemberId: string | null;
  leadId?: string;
}

/**
 * Creates a student. The branch must be open and one the person works in.
 * Sensitive fields are sealed before they are written.
 *
 * @param student - Validated input, with the counsellor already resolved
 * @throws AppError not_found for a branch the person cannot use
 */
export async function createStudent(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  student: NewStudent,
): Promise<{ studentId: string }> {
  await assertUsableBranch(db, actor, student.branchId);
  const created = await db.student.create({
    data: {
      orgId: actor.orgId,
      branchId: student.branchId,
      fullName: student.fullName,
      phone: student.phone,
      phoneKey: phoneKey(student.phone),
      email: student.email ?? null,
      preferredLanguage: student.preferredLanguage ?? 'en',
      destinationCountry: student.destinationCountry ?? null,
      intake: student.intake ?? null,
      levelSought: student.levelSought ?? null,
      counsellorMemberId: student.counsellorMemberId,
      documentationOfficerMemberId: null,
      leadId: student.leadId ?? null,
      dateOfBirthSealed:
        student.dateOfBirth === undefined
          ? null
          : sealed(fieldKey, actor.orgId, 'dateOfBirth', student.dateOfBirth),
      passportNumberSealed:
        student.passportNumber === undefined
          ? null
          : sealed(fieldKey, actor.orgId, 'passportNumber', student.passportNumber),
      createdByMemberId: actorMemberId,
    },
    select: { id: true },
  });
  return { studentId: created.id };
}

function sealedUpdate(
  fieldKey: FieldKey,
  orgId: string,
  field: SensitiveStudentField,
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  return sealed(fieldKey, orgId, field, value);
}

/**
 * Changes a student's profile. Moving to another branch is a manager's change.
 *
 * @throws AppError not_found outside scope; forbidden for a branch move by a non-manager
 */
export async function updateStudentProfile(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  change: { studentId: string; body: UpdateStudentProfileBody },
): Promise<{ studentId: string }> {
  const student = await loadVisibleStudent(db, actor, actorMemberId, change.studentId);
  const { body } = change;
  if (body.branchId !== undefined && body.branchId !== student.branchId) {
    if (!MANAGER_ROLES.some((role) => role === actor.role)) {
      throw new AppError('forbidden', 'Only a manager can move a student to another branch');
    }
    await assertUsableBranch(db, actor, body.branchId);
    await copyScopeToApplications(db, student.id, { branchId: body.branchId });
  }
  await db.student.update({
    where: { id: student.id },
    data: {
      fullName: body.fullName,
      phone: body.phone,
      phoneKey: body.phone === undefined ? undefined : phoneKey(body.phone),
      email: body.email,
      preferredLanguage: body.preferredLanguage,
      branchId: body.branchId,
      destinationCountry: body.destinationCountry,
      intake: body.intake,
      levelSought: body.levelSought,
      dateOfBirthSealed: sealedUpdate(fieldKey, actor.orgId, 'dateOfBirth', body.dateOfBirth),
      passportNumberSealed: sealedUpdate(
        fieldKey,
        actor.orgId,
        'passportNumber',
        body.passportNumber,
      ),
    },
    select: { id: true },
  });
  return { studentId: student.id };
}

/**
 * Sets or clears a student's counsellor and documentation officer.
 *
 * @throws AppError not_found outside scope or for an inactive member; invalid_input
 *   for a member whose role cannot hold that assignment
 */
export async function assignStudent(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { studentId: string; body: AssignStudentBody },
): Promise<{ studentId: string }> {
  const student = await loadVisibleStudent(db, actor, actorMemberId, change.studentId);
  const { counsellorMemberId, documentationOfficerMemberId } = change.body;
  if (typeof counsellorMemberId === 'string') {
    await loadActiveMember(db, counsellorMemberId, COUNSELLOR_ROLES);
  }
  if (typeof documentationOfficerMemberId === 'string') {
    await loadActiveMember(db, documentationOfficerMemberId, DOCUMENTATION_OFFICER_ROLES);
  }
  await db.student.update({
    where: { id: student.id },
    data: { counsellorMemberId, documentationOfficerMemberId },
    select: { id: true },
  });
  await copyScopeToApplications(db, student.id, {
    counsellorMemberId,
    documentationOfficerMemberId,
  });
  return { studentId: student.id };
}

/**
 * Moves a student to another stage, through STUDENT_STAGE_MACHINE only, and
 * records the move for the timeline. The write is conditional on the stage
 * read, so two people moving the same student at once cannot both succeed.
 *
 * Gated moves (STUDENT_STAGE_GATES) also need the signed agreement or the file
 * approval they name.
 *
 * @throws AppError not_found outside scope; forbidden for a move the table does not
 *   give the role; conflict when a gate is not passed or the student changed stage meanwhile
 */
export async function changeStudentStage(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { studentId: string; stage: StudentStage },
): Promise<{ studentId: string }> {
  const student = await loadVisibleStudent(db, actor, actorMemberId, change.studentId);
  if (!canMoveStage(STUDENT_STAGE_MACHINE, student.stage, change.stage, actor.role)) {
    throw new AppError('forbidden', 'This stage change is not allowed', {
      logContext: { studentId: student.id, from: student.stage, to: change.stage },
    });
  }
  await assertGatesPassed(db, student.id, gatesForMove(student.stage, change.stage));
  const moved = await db.student.updateMany({
    where: { id: student.id, stage: student.stage },
    data: { stage: change.stage },
  });
  if (moved.count !== 1) {
    throw new AppError('conflict', 'This student’s stage changed meanwhile. Reload and try again', {
      logContext: { studentId: student.id },
    });
  }
  await db.studentStageChange.create({
    data: {
      orgId: actor.orgId,
      studentId: student.id,
      fromStage: student.stage,
      toStage: change.stage,
      changedByMemberId: actorMemberId,
    },
    select: { id: true },
  });
  return { studentId: student.id };
}

/**
 * Reads one sensitive field in clear. The route that calls this writes an
 * audit event naming the field, in the same transaction.
 *
 * @returns The value, or null when it is not recorded
 * @throws AppError not_found outside scope
 */
export async function revealStudentField(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  request: { studentId: string; field: SensitiveStudentField },
): Promise<{ studentId: string; field: SensitiveStudentField; value: string | null }> {
  const student = await loadVisibleStudent(db, actor, actorMemberId, request.studentId);
  const row = await db.student.findUniqueOrThrow({
    where: { id: student.id },
    select: { dateOfBirthSealed: true, passportNumberSealed: true },
  });
  const stored = request.field === 'dateOfBirth' ? row.dateOfBirthSealed : row.passportNumberSealed;
  const value =
    stored === null
      ? null
      : openField(fieldKey, stored, {
          orgId: actor.orgId,
          model: STUDENT_MODEL,
          field: request.field,
        });
  return { studentId: student.id, field: request.field, value };
}

/**
 * Opens the student's date of birth for a rule that needs it on the server
 * (the under-18 consent check). The value never leaves the calling service:
 * it is not returned to a client and not logged. The change it guards is
 * audited by its route.
 *
 * @param student - A student already loaded through the tenant client and within scope
 * @returns The AD date `YYYY-MM-DD`, or null when not recorded
 * @throws AppError not_found when the student record has gone
 */
export async function readDateOfBirthForCheck(
  db: TenantTransaction,
  fieldKey: FieldKey,
  student: { orgId: string; studentId: string },
): Promise<string | null> {
  const row = await db.student.findUnique({
    where: { id: student.studentId },
    select: { dateOfBirthSealed: true },
  });
  if (!row) throw notFound('Student', { studentId: student.studentId });
  if (!row.dateOfBirthSealed) return null;
  return openField(fieldKey, row.dateOfBirthSealed, {
    orgId: student.orgId,
    model: STUDENT_MODEL,
    field: 'dateOfBirth',
  });
}
