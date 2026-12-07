import * as z from 'zod/mini';
import { CHECKLIST_ITEM_STATUSES } from './documents';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { PROVIDER_GATES } from './providers';
import {
  DateOnlySchema,
  DESTINATION_COUNTRIES,
  IntakeSchema,
  MemberRefSchema,
  ShortTextSchema,
} from './records';
import type { StageMachine } from './stage-machine';
import type { StudentStage } from './students';

/**
 * Applications to providers (`/applications`, `/applications/[id]` and the
 * Applications tab of a student). One student can have several, each to one
 * provider for one course and intake.
 */

/**
 * The application track of the destination pack (`packs/au/stages.json`).
 * The codes are kept here so the state machine can be code; the names come
 * from the pack, and a test checks the two agree.
 */
export const APPLICATION_STAGES = [
  'preparing',
  'submitted',
  'provider_gs_check',
  'conditional_offer',
  'unconditional_offer',
  'accepted_deposit_paid',
  'coe_issued',
  'deferred',
  'withdrawn',
  'rejected_by_provider',
  'offer_lapsed',
] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];

const FILE_STAFF = ['owner', 'branch_manager', 'counsellor', 'documentation_officer'] as const;
const COUNSELLING_STAFF = ['owner', 'branch_manager', 'counsellor'] as const;
const MANAGERS = ['owner', 'branch_manager'] as const;

/**
 * Who may move an application between stages. Counsellors submit, accept and
 * withdraw (the student's decisions they act on); anyone on the file records
 * what the provider did. A wrong submission can be taken back to preparing.
 * Rejected and lapsed are final: a new application is created instead.
 */
export const APPLICATION_STAGE_MACHINE: StageMachine<ApplicationStage> = {
  preparing: [
    { to: 'submitted', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  submitted: [
    { to: 'preparing', roles: COUNSELLING_STAFF },
    { to: 'provider_gs_check', roles: FILE_STAFF },
    { to: 'conditional_offer', roles: FILE_STAFF },
    { to: 'unconditional_offer', roles: FILE_STAFF },
    { to: 'rejected_by_provider', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  provider_gs_check: [
    { to: 'conditional_offer', roles: FILE_STAFF },
    { to: 'unconditional_offer', roles: FILE_STAFF },
    { to: 'rejected_by_provider', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  conditional_offer: [
    { to: 'unconditional_offer', roles: FILE_STAFF },
    { to: 'offer_lapsed', roles: FILE_STAFF },
    { to: 'deferred', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  unconditional_offer: [
    { to: 'accepted_deposit_paid', roles: COUNSELLING_STAFF },
    { to: 'offer_lapsed', roles: FILE_STAFF },
    { to: 'deferred', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  accepted_deposit_paid: [
    { to: 'coe_issued', roles: FILE_STAFF },
    { to: 'deferred', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  coe_issued: [
    { to: 'deferred', roles: COUNSELLING_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  // A deferral usually comes back as a new offer for a later intake.
  deferred: [
    { to: 'conditional_offer', roles: FILE_STAFF },
    { to: 'unconditional_offer', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  // Reopening a withdrawn application is a manager's decision.
  withdrawn: [{ to: 'preparing', roles: MANAGERS }],
  rejected_by_provider: [],
  offer_lapsed: [],
};

/**
 * Moves that send the application to the provider. The provider gate is
 * checked again here, because a registration check can go out of date
 * between creating the application and submitting it.
 */
export const PROVIDER_GATED_MOVES: readonly { from: ApplicationStage; to: ApplicationStage }[] = [
  { from: 'preparing', to: 'submitted' },
];

/** @returns true when the move needs the provider gate open */
export function isProviderGatedMove(from: ApplicationStage, to: ApplicationStage): boolean {
  return PROVIDER_GATED_MOVES.some((move) => move.from === from && move.to === to);
}

/**
 * The No Objection Certificate (`docs/03-workflows.md`, step 7). Recorded on
 * the application: the bank will not remit tuition without it.
 */
export const NOC_STATUSES = ['applied', 'issued'] as const;
export type NocStatus = (typeof NOC_STATUSES)[number];

/** The source pack rule the NOC gate enforces (`packs/np/agent-rules.json`). */
export const NOC_BEFORE_PAYMENT_RULE = 'np.noc-before-payment';

/** The application stage that needs an issued NOC: the deposit goes by bank only after it. */
export const NOC_GATED_STAGE = 'accepted_deposit_paid' satisfies ApplicationStage;

/**
 * Stages that rely on an issued NOC. Once an application is at one of them,
 * its NOC cannot go back to `applied`: the payment was recorded against it.
 */
export const NOC_RELIED_ON_STAGES = [
  'accepted_deposit_paid',
  'coe_issued',
] as const satisfies readonly ApplicationStage[];

/**
 * Checklist rules for the NOC application are the `np` pack's rules whose ID
 * starts with this. The pack loader already requires every rule ID of a pack
 * to start with its code, so the prefix names one pack's NOC rules and no
 * pack field had to be added.
 */
export const NOC_CHECKLIST_RULE_PREFIX = 'np-noc-';

/** @returns true for a checklist rule that asks for a document of the NOC application */
export function isNocChecklistRule(ruleId: string): boolean {
  return ruleId.startsWith(NOC_CHECKLIST_RULE_PREFIX);
}

const NOC_NUMBER_MAX_LENGTH = 60;

/** The NOC number as written on the certificate. Personal data. */
export const NocNumberSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(NOC_NUMBER_MAX_LENGTH));

/** The whole NOC record, replaced on each save. */
export const RecordNocBodySchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('applied'), appliedOn: DateOnlySchema }),
  z
    .strictObject({
      status: z.literal('issued'),
      appliedOn: DateOnlySchema,
      issuedOn: DateOnlySchema,
      nocNumber: NocNumberSchema,
    })
    .check(
      z.refine((body) => body.issuedOn >= body.appliedOn, {
        error: 'The NOC was issued before it was applied for',
        path: ['issuedOn'],
      }),
    ),
]);

export const NocSchema = z.object({
  status: z.enum(NOC_STATUSES),
  appliedOn: z.string(),
  issuedOn: z.nullable(z.string()),
  nocNumber: z.nullable(z.string()),
  recordedBy: z.nullable(MemberRefSchema),
  recordedAt: z.string(),
});

/**
 * The documents the NOC application needs: the student's checklist items
 * that come from the `np` pack's NOC rules, and NOC rules not yet decided
 * because a fact is not recorded.
 */
export const NocDocumentsSchema = z.object({
  checklistGenerated: z.boolean(),
  items: z.array(
    z.object({
      checklistItemId: z.nullable(z.string()),
      documentType: z.string(),
      nameEn: z.string(),
      /** Null when the checklist asks for it but no item exists yet. */
      status: z.nullable(z.enum(CHECKLIST_ITEM_STATUSES)),
    }),
  ),
  undetermined: z.array(
    z.object({
      ruleId: z.string(),
      documentType: z.string(),
      missingFacts: z.array(z.string()),
    }),
  ),
});

/**
 * Student stages in which a new application may be created. The student
 * gates (signed agreement, file approval) are checked again as well.
 */
export const APPLICATION_OPEN_STUDENT_STAGES: readonly StudentStage[] = [
  'applications',
  'enrolment',
];

const COURSE_CODE_MAX_LENGTH = 40;
const COURSE_CODE_PATTERN = /^[A-Za-z0-9 -]+$/;

/** A course code as the provider or register writes it. */
export const CourseCodeSchema = z
  .string()
  .check(
    z.trim(),
    z.toUpperCase(),
    z.minLength(1),
    z.maxLength(COURSE_CODE_MAX_LENGTH),
    z.regex(COURSE_CODE_PATTERN, 'Expected letters, digits, spaces and hyphens'),
  );

export const ApplicationParamsSchema = z.strictObject({ applicationId: ObjectIdSchema });

/** Filters only: every value is an ID or a code, so it is safe in a URL. */
export const ApplicationBoardQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  stage: z.optional(z.enum(APPLICATION_STAGES)),
  providerId: z.optional(ObjectIdSchema),
  intake: z.optional(IntakeSchema),
});

export const StudentApplicationsQuerySchema = PageQuerySchema;
export const ApplicationHistoryQuerySchema = PageQuerySchema;

export const ApplicationStagesQuerySchema = z.strictObject({
  destinationCountry: z._default(z.enum(DESTINATION_COUNTRIES), 'AU'),
});

export const CreateApplicationBodySchema = z.strictObject({
  providerId: ObjectIdSchema,
  courseName: ShortTextSchema,
  courseCode: z.optional(CourseCodeSchema),
  intake: IntakeSchema,
});

/**
 * Send only what changes. `null` clears an optional field. The provider is
 * not changed: an application to another provider is a new application.
 */
export const UpdateApplicationBodySchema = z
  .strictObject({
    courseName: z.optional(ShortTextSchema),
    courseCode: z.optional(z.nullable(CourseCodeSchema)),
    intake: z.optional(IntakeSchema),
    /** The provider's own application ID, recorded after submitting in their portal. */
    externalReference: z.optional(z.nullable(ShortTextSchema)),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const ChangeApplicationStageBodySchema = z.strictObject({
  stage: z.enum(APPLICATION_STAGES),
});

const NamedRefSchema = z.object({ id: z.string(), name: z.string() });

export const ApplicationListItemSchema = z.object({
  id: z.string(),
  student: z.object({ id: z.string(), fullName: z.string() }),
  provider: NamedRefSchema,
  courseName: z.string(),
  intake: z.string(),
  stage: z.enum(APPLICATION_STAGES),
  counsellor: z.nullable(MemberRefSchema),
  stageChangedAt: z.string(),
  updatedAt: z.string(),
});

export const ApplicationSchema = z.object({
  ...ApplicationListItemSchema.shape,
  destinationCountry: z.enum(DESTINATION_COUNTRIES),
  courseCode: z.nullable(z.string()),
  externalReference: z.nullable(z.string()),
  branchId: z.string(),
  documentationOfficer: z.nullable(MemberRefSchema),
  createdBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
  /** Stages the signed-in person may move this application to. */
  nextStages: z.array(z.enum(APPLICATION_STAGES)),
  /** Provider gates closed today. Submitting needs them all open. */
  providerGates: z.array(z.enum(PROVIDER_GATES)),
  noc: z.nullable(NocSchema),
  nocDocuments: NocDocumentsSchema,
  /** The visa case opened from this application, if any. */
  visaCaseId: z.nullable(z.string()),
});

/** One stage change, newest first. `from` is null for the creation. */
export const ApplicationStageChangeSchema = z.object({
  id: z.string(),
  from: z.nullable(z.enum(APPLICATION_STAGES)),
  to: z.enum(APPLICATION_STAGES),
  changedBy: z.nullable(MemberRefSchema),
  at: z.string(),
});

/** Board columns: each stage with its name from the pack and how many applications the person sees in it. */
export const ApplicationStagesSchema = z.object({
  destinationCountry: z.enum(DESTINATION_COUNTRIES),
  /** The pack the names came from. A pack past `nextReview` is shown with its review date. */
  pack: z.object({
    code: z.string(),
    version: z.string(),
    status: z.string(),
    nextReview: z.string(),
  }),
  stages: z.array(
    z.object({
      code: z.enum(APPLICATION_STAGES),
      name: z.string(),
      sideState: z.boolean(),
      count: z.number(),
    }),
  ),
});

export const ApplicationChangeResultSchema = z.object({
  applicationId: z.string(),
  studentId: z.string(),
});

/**
 * Fields of the application pack, in the order they are shown. Values are
 * the consultancy's own records; nothing is filled in by a model.
 */
export const APPLICATION_PACK_FIELDS = [
  'student.full_name',
  'student.date_of_birth',
  'student.passport_number',
  'student.email',
  'student.phone',
  'course.name',
  'course.code',
  'course.intake',
  'provider.registration_code',
  'application.external_reference',
] as const;
export type ApplicationPackField = (typeof APPLICATION_PACK_FIELDS)[number];

/**
 * Pack fields that are sensitive: never sent with the pack. Copy them after
 * reading them in clear through the student reveal route named here, which
 * is audited per read.
 */
export const APPLICATION_PACK_SENSITIVE_FIELDS = {
  'student.date_of_birth': 'dateOfBirth',
  'student.passport_number': 'passportNumber',
} as const satisfies Partial<Record<ApplicationPackField, 'dateOfBirth' | 'passportNumber'>>;

export const ApplicationPackSchema = z.object({
  applicationId: z.string(),
  studentId: z.string(),
  provider: z.object({
    id: z.string(),
    name: z.string(),
    /** Opened by a person in their own browser session. We never log in to it. */
    portalUrl: z.nullable(z.string()),
  }),
  providerGates: z.array(z.enum(PROVIDER_GATES)),
  /** Whether a file approval currently counts. Documents below are the approved ones either way. */
  fileApproved: z.boolean(),
  fields: z.array(
    z.object({
      key: z.enum(APPLICATION_PACK_FIELDS),
      /** Always null for a sensitive field: reveal it through the audited student route. */
      value: z.nullable(z.string()),
      sensitive: z.boolean(),
      isSet: z.boolean(),
    }),
  ),
  /** Approved documents, in checklist order, each with a file name that holds no personal data. */
  documents: z.array(
    z.object({
      documentId: z.string(),
      checklistItemId: z.string(),
      documentType: z.string(),
      nameEn: z.string(),
      fileName: z.string(),
      format: z.nullable(z.string()),
      pages: z.nullable(z.number()),
      bytes: z.nullable(z.number()),
    }),
  ),
  /** Checklist items still asked for and not yet approved. */
  outstanding: z.array(
    z.object({
      checklistItemId: z.string(),
      documentType: z.string(),
      nameEn: z.string(),
      status: z.string(),
    }),
  ),
});

export type RecordNocBody = z.infer<typeof RecordNocBodySchema>;
export type Noc = z.infer<typeof NocSchema>;
export type NocDocuments = z.infer<typeof NocDocumentsSchema>;
export type ApplicationBoardQuery = z.infer<typeof ApplicationBoardQuerySchema>;
export type CreateApplicationBody = z.infer<typeof CreateApplicationBodySchema>;
export type UpdateApplicationBody = z.infer<typeof UpdateApplicationBodySchema>;
export type ApplicationListItem = z.infer<typeof ApplicationListItemSchema>;
export type Application = z.infer<typeof ApplicationSchema>;
export type ApplicationStageChange = z.infer<typeof ApplicationStageChangeSchema>;
export type ApplicationStages = z.infer<typeof ApplicationStagesSchema>;
export type ApplicationPack = z.infer<typeof ApplicationPackSchema>;
