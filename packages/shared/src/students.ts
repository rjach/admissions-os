import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import {
  DateOnlySchema,
  DESTINATION_COUNTRIES,
  EmailOrNullSchema,
  FullNameSchema,
  IntakeSchema,
  MemberRefSchema,
  NoteSchema,
  PageLimitSchema,
  PhoneSchema,
  PREFERRED_LANGUAGES,
  SearchTextSchema,
  STUDY_LEVELS,
} from './records';
import type { StageMachine } from './stage-machine';

/** Students: `/students` and the Overview, Profile and Timeline tabs of `/students/[id]`. */

/**
 * The student's overall stage, from onboarding to after arrival
 * (`docs/03-workflows.md`). Applications and visa cases have their own boards.
 * There is deliberately no "refused" stage: a visa refusal is sensitive data
 * and belongs to the visa case, not to a field every list shows.
 */
export const STUDENT_STAGES = [
  'onboarding',
  'documents',
  'applications',
  'enrolment',
  'visa',
  'pre_departure',
  'abroad',
  'completed',
  'withdrawn',
] as const;
export type StudentStage = (typeof STUDENT_STAGES)[number];

/** Stages in which a student is no longer worked on. */
export const CLOSED_STUDENT_STAGES: readonly StudentStage[] = ['completed', 'withdrawn'];

const FILE_STAFF = ['owner', 'branch_manager', 'counsellor', 'documentation_officer'] as const;
const COUNSELLING_STAFF = ['owner', 'branch_manager', 'counsellor'] as const;
const MANAGERS = ['owner', 'branch_manager'] as const;

/**
 * Who may move a student between stages. Gates from `docs/03-workflows.md`
 * sit on top, in STUDENT_STAGE_GATES: signed agreement, file approval and CoE
 * are enforced; consent arrives with the portal.
 */
export const STUDENT_STAGE_MACHINE: StageMachine<StudentStage> = {
  onboarding: [
    { to: 'documents', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  documents: [
    { to: 'onboarding', roles: FILE_STAFF },
    { to: 'applications', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  applications: [
    { to: 'documents', roles: FILE_STAFF },
    { to: 'enrolment', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  enrolment: [
    { to: 'applications', roles: FILE_STAFF },
    { to: 'visa', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  visa: [
    { to: 'enrolment', roles: FILE_STAFF },
    // A student who applies again after a decision goes back to applications.
    { to: 'applications', roles: FILE_STAFF },
    { to: 'pre_departure', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  pre_departure: [
    { to: 'abroad', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  abroad: [{ to: 'completed', roles: MANAGERS }],
  completed: [],
  // Reopening a withdrawn student is a manager's decision.
  withdrawn: [{ to: 'onboarding', roles: MANAGERS }],
};

/**
 * Gates (`docs/03-workflows.md`): a condition a named person completes before
 * the student moves on. The onboarding gates block the documents stage; the
 * file approval blocks applications; an application with its CoE issued blocks
 * the visa stage, because the CoE is needed for the visa (`docs/glossary.md`).
 * `current_consent` is the student's consent, given in the portal or recorded
 * from paper, and not withdrawn (Release 1, area 8).
 * Moves back and withdrawals are never gated.
 */
export const STUDENT_STAGE_GATES = [
  'current_consent',
  'signed_agreement',
  'file_approval',
  'coe_issued',
] as const;
export type StudentStageGate = (typeof STUDENT_STAGE_GATES)[number];

const GATED_MOVES: readonly {
  from: StudentStage;
  to: StudentStage;
  gates: readonly StudentStageGate[];
}[] = [
  { from: 'onboarding', to: 'documents', gates: ['current_consent', 'signed_agreement'] },
  { from: 'documents', to: 'applications', gates: ['signed_agreement', 'file_approval'] },
  { from: 'enrolment', to: 'visa', gates: ['coe_issued'] },
];

/**
 * The gates a stage move must pass, on top of the stage machine.
 *
 * @returns The gates, empty when the move has none
 */
export function gatesForMove(from: StudentStage, to: StudentStage): readonly StudentStageGate[] {
  return GATED_MOVES.find((move) => move.from === from && move.to === to)?.gates ?? [];
}

/**
 * Sensitive fields on the student record. Stored encrypted, never in a list,
 * masked on the record, and read in clear only through an audited reveal.
 * The value is the path segment of the reveal route.
 */
export const SENSITIVE_STUDENT_FIELDS = {
  dateOfBirth: 'date-of-birth',
  passportNumber: 'passport-number',
} as const;
export type SensitiveStudentField = keyof typeof SENSITIVE_STUDENT_FIELDS;

const PASSPORT_NUMBER_MAX_LENGTH = 30;
const PASSPORT_NUMBER_MIN_LENGTH = 5;
const PASSPORT_NUMBER_PATTERN = /^[A-Z0-9-]+$/;

/** As printed in the passport. Sensitive. */
export const PassportNumberSchema = z
  .string()
  .check(
    z.trim(),
    z.toUpperCase(),
    z.minLength(PASSPORT_NUMBER_MIN_LENGTH),
    z.maxLength(PASSPORT_NUMBER_MAX_LENGTH),
    z.regex(PASSPORT_NUMBER_PATTERN, 'Expected letters, digits and hyphens'),
  );

/**
 * Date of birth in the AD calendar, `YYYY-MM-DD`, as staff enter it. Dates read
 * from documents keep their original calendar on the document record instead.
 */
export const DateOfBirthSchema = DateOnlySchema;

export const StudentParamsSchema = z.strictObject({ studentId: ObjectIdSchema });

const studentFilters = {
  stage: z.optional(z.enum(STUDENT_STAGES)),
  intake: z.optional(IntakeSchema),
  counsellorMemberId: z.optional(ObjectIdSchema),
  branchId: z.optional(ObjectIdSchema),
  destinationCountry: z.optional(z.enum(DESTINATION_COUNTRIES)),
};

/** Filters only. Every value is an ID or a code, so it is safe in a URL. */
export const StudentListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  ...studentFilters,
});

/**
 * A search by name, phone or email. Search text is personal data, so it is
 * sent in the body of a POST and never in a URL, and each search is audited.
 */
export const StudentSearchBodySchema = z.strictObject({
  ...studentFilters,
  text: SearchTextSchema,
  cursor: z.optional(z.string().check(z.minLength(1))),
  limit: PageLimitSchema,
});

export const StudentListItemSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  stage: z.enum(STUDENT_STAGES),
  branchId: z.string(),
  counsellor: z.nullable(MemberRefSchema),
  intake: z.nullable(z.string()),
  destinationCountry: z.nullable(z.enum(DESTINATION_COUNTRIES)),
  updatedAt: z.string(),
});

const MaskedFieldSchema = z.object({ isSet: z.boolean() });

export const StudentSchema = z.object({
  ...StudentListItemSchema.shape,
  phone: z.string(),
  email: z.nullable(z.string()),
  preferredLanguage: z.enum(PREFERRED_LANGUAGES),
  levelSought: z.nullable(z.enum(STUDY_LEVELS)),
  documentationOfficer: z.nullable(MemberRefSchema),
  /** The lead this student came from, if any. */
  leadId: z.nullable(z.string()),
  createdAt: z.string(),
  /** Masked: only whether each is recorded. Read in clear through the reveal route. */
  sensitive: z.object({
    dateOfBirth: MaskedFieldSchema,
    passportNumber: MaskedFieldSchema,
  }),
  /** Stages the signed-in person may move this student to. */
  nextStages: z.array(z.enum(STUDENT_STAGES)),
});

export const CreateStudentBodySchema = z.strictObject({
  fullName: FullNameSchema,
  phone: PhoneSchema,
  email: z.optional(EmailOrNullSchema),
  preferredLanguage: z.optional(z.enum(PREFERRED_LANGUAGES)),
  branchId: ObjectIdSchema,
  /** Omitted: a counsellor creating the student becomes their counsellor. */
  counsellorMemberId: z.optional(ObjectIdSchema),
  destinationCountry: z.optional(z.enum(DESTINATION_COUNTRIES)),
  intake: z.optional(IntakeSchema),
  levelSought: z.optional(z.enum(STUDY_LEVELS)),
  dateOfBirth: z.optional(DateOfBirthSchema),
  passportNumber: z.optional(PassportNumberSchema),
});

/** Send only what changes. `null` clears an optional field. Moving branch is a manager's change. */
export const UpdateStudentProfileBodySchema = z
  .strictObject({
    fullName: z.optional(FullNameSchema),
    phone: z.optional(PhoneSchema),
    email: z.optional(EmailOrNullSchema),
    preferredLanguage: z.optional(z.enum(PREFERRED_LANGUAGES)),
    branchId: z.optional(ObjectIdSchema),
    destinationCountry: z.optional(z.nullable(z.enum(DESTINATION_COUNTRIES))),
    intake: z.optional(z.nullable(IntakeSchema)),
    levelSought: z.optional(z.nullable(z.enum(STUDY_LEVELS))),
    dateOfBirth: z.optional(z.nullable(DateOfBirthSchema)),
    passportNumber: z.optional(z.nullable(PassportNumberSchema)),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

/** Send the roles to change. `null` removes the person from that role. */
export const AssignStudentBodySchema = z
  .strictObject({
    counsellorMemberId: z.optional(z.nullable(ObjectIdSchema)),
    documentationOfficerMemberId: z.optional(z.nullable(ObjectIdSchema)),
  })
  .check(
    z.refine((body) => Object.keys(body).length > 0, 'Send at least one assignment to change'),
  );

export const ChangeStudentStageBodySchema = z.strictObject({ stage: z.enum(STUDENT_STAGES) });

export const StudentChangeResultSchema = z.object({ studentId: z.string() });

export const RevealedStudentFieldSchema = z.object({
  studentId: z.string(),
  field: z.enum(['dateOfBirth', 'passportNumber']),
  /** Null when the field is not recorded. */
  value: z.nullable(z.string()),
});

export const TimelineQuerySchema = PageQuerySchema;

const TimelineActorSchema = z.object({
  /**
   * `member` for a colleague; `platform_support` for Admissions OS support, never
   * named; `system` for a background job, with the colleague whose action queued it;
   * `student` for the student in the portal (never a member).
   */
  kind: z.enum(['member', 'platform_support', 'system', 'student']),
  member: z.nullable(MemberRefSchema),
});

/**
 * One line of a student's timeline, newest first. Built from the audit log,
 * stage changes and notes. Append-only: nothing in it is ever edited.
 */
export const TimelineEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('event'),
    id: z.string(),
    at: z.string(),
    actor: TimelineActorSchema,
    /** The audit action, for example `student.update`. The web app words it. */
    action: z.string(),
  }),
  z.object({
    kind: z.literal('stage_change'),
    id: z.string(),
    at: z.string(),
    actor: TimelineActorSchema,
    from: z.enum(STUDENT_STAGES),
    to: z.enum(STUDENT_STAGES),
  }),
  z.object({
    kind: z.literal('note'),
    id: z.string(),
    at: z.string(),
    note: NoteSchema,
  }),
]);

export type StudentListQuery = z.infer<typeof StudentListQuerySchema>;
export type StudentSearchBody = z.infer<typeof StudentSearchBodySchema>;
export type StudentListItem = z.infer<typeof StudentListItemSchema>;
export type Student = z.infer<typeof StudentSchema>;
export type CreateStudentBody = z.infer<typeof CreateStudentBodySchema>;
export type UpdateStudentProfileBody = z.infer<typeof UpdateStudentProfileBodySchema>;
export type AssignStudentBody = z.infer<typeof AssignStudentBodySchema>;
export type TimelineEntry = z.infer<typeof TimelineEntrySchema>;
