import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { type Role } from './permissions';
import { DateOnlySchema, DESTINATION_COUNTRIES, MemberRefSchema, ShortTextSchema } from './records';
import type { StageMachine } from './stage-machine';

/**
 * Visa cases (`/visa`, `/visa/[id]`, `docs/03-workflows.md` steps 8 and 9).
 * One per application, opened by staff from an application whose CoE is
 * issued; at most one open case per student. Lodgement happens in
 * ImmiAccount, done by a person: we record the date and reference only.
 */

/**
 * The visa track of the destination pack (`packs/au/stages.json`). The codes
 * are kept here so the state machine can be code; the names come from the
 * pack, and a test checks the two agree.
 */
export const VISA_STAGES = [
  'evidence_gathering',
  'oshc_arranged',
  'health_examination',
  'biometrics',
  'ready_to_lodge',
  'lodged',
  'further_information_requested',
  'granted',
  'refused',
  'withdrawn',
] as const;
export type VisaStage = (typeof VISA_STAGES)[number];

/** Preparation stages. They move freely between each other: the order varies by student. */
export const VISA_PREPARATION_STAGES = [
  'evidence_gathering',
  'oshc_arranged',
  'health_examination',
  'biometrics',
] as const satisfies readonly VisaStage[];

/** A case at one of these is closed: it no longer counts as the student's open case. */
export const VISA_CLOSED_STAGES = [
  'granted',
  'refused',
  'withdrawn',
] as const satisfies readonly VisaStage[];

/**
 * Stages at which the lodge gate's records (OSHC, health examination,
 * biometrics) may be corrected but not cleared. Clearing one means moving
 * the case back to preparation first.
 */
export const VISA_SIGNED_OFF_STAGES = [
  'ready_to_lodge',
  'lodged',
  'further_information_requested',
] as const satisfies readonly VisaStage[];

/** The application stage a case is opened from. */
export const VISA_CASE_OPENS_AT = 'coe_issued';

const FILE_STAFF = ['owner', 'branch_manager', 'counsellor', 'documentation_officer'] as const;
const COUNSELLING_STAFF = ['owner', 'branch_manager', 'counsellor'] as const;
/** Who signs the file off as ready to lodge (`03-workflows.md`, step 8). Same as `visa.sign_off`. */
export const VISA_SIGN_OFF_ROLES = [
  'owner',
  'branch_manager',
  'documentation_officer',
] as const satisfies readonly Role[];

function preparationMoves(from: VisaStage) {
  return [
    ...VISA_PREPARATION_STAGES.filter((stage) => stage !== from).map((to) => ({
      to,
      roles: FILE_STAFF,
    })),
    { to: 'ready_to_lodge' as const, roles: VISA_SIGN_OFF_ROLES },
    { to: 'withdrawn' as const, roles: COUNSELLING_STAFF },
  ];
}

/**
 * Who may move a visa case between stages. Preparation stages move freely;
 * `ready_to_lodge` is the documentation officer's gate; after that the
 * pack's track: lodged, further information, granted or refused. A signed-off
 * file can go back to preparation. Granted, refused and withdrawn are final.
 */
export const VISA_STAGE_MACHINE: StageMachine<VisaStage> = {
  evidence_gathering: preparationMoves('evidence_gathering'),
  oshc_arranged: preparationMoves('oshc_arranged'),
  health_examination: preparationMoves('health_examination'),
  biometrics: preparationMoves('biometrics'),
  ready_to_lodge: [
    { to: 'lodged', roles: FILE_STAFF },
    ...VISA_PREPARATION_STAGES.map((to) => ({ to, roles: FILE_STAFF })),
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  lodged: [
    { to: 'further_information_requested', roles: FILE_STAFF },
    { to: 'granted', roles: FILE_STAFF },
    { to: 'refused', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  // Back to lodged once the information is sent and the case waits for a decision again.
  further_information_requested: [
    { to: 'lodged', roles: FILE_STAFF },
    { to: 'granted', roles: FILE_STAFF },
    { to: 'refused', roles: FILE_STAFF },
    { to: 'withdrawn', roles: COUNSELLING_STAFF },
  ],
  granted: [],
  refused: [],
  withdrawn: [],
};

/**
 * Refusal reason categories (Release 1 plan, area 5). A fixed internal list,
 * used only for the owner's aggregate view. Never a prediction about a student.
 */
export const VISA_REFUSAL_CATEGORIES = [
  'genuine_student',
  'financial_capacity',
  'english',
  'documents',
  'health',
  'character',
  'other',
] as const;
export type VisaRefusalCategory = (typeof VISA_REFUSAL_CATEGORIES)[number];

/**
 * What the ready-to-lodge gate checks, each a step a named person completes.
 * The web app words each code with how to fix it.
 */
export const VISA_LODGE_GATES = [
  'file_approval_missing',
  'oshc_missing',
  'health_examination_missing',
  'biometrics_missing',
  'funds_worksheet_missing',
  'funds_rate_missing',
  'funds_shortfall',
  'funds_evidence_changed',
  'funds_pack_changed',
] as const;
export type VisaLodgeGate = (typeof VISA_LODGE_GATES)[number];

/** Title of the task created when a request for information is recorded. Holds no personal data. */
export const FURTHER_INFORMATION_TASK_TITLE = 'Answer the visa request for further information';

const REFERENCE_MAX_LENGTH = 60;
const CONDITIONS_MAX_LENGTH = 2000;

/** A reference as written by the issuer: CoE number, health examination ID, lodgement reference. */
export const VisaReferenceSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(REFERENCE_MAX_LENGTH));

const notBefore =
  (laterKey: string, earlierKey: string) =>
  (value: Record<string, unknown>): boolean => {
    const later = value[laterKey];
    const earlier = value[earlierKey];
    // ISO dates of equal length sort as text in date order.
    return typeof later !== 'string' || typeof earlier !== 'string' || later >= earlier;
  };

const CoeSchema = z
  .strictObject({
    number: VisaReferenceSchema,
    courseStartsOn: DateOnlySchema,
    courseEndsOn: DateOnlySchema,
  })
  .check(
    z.refine(notBefore('courseEndsOn', 'courseStartsOn'), {
      error: 'The course ends before it starts',
      path: ['courseEndsOn'],
    }),
  );

const OshcSchema = z
  .strictObject({
    providerName: ShortTextSchema,
    startsOn: DateOnlySchema,
    endsOn: DateOnlySchema,
  })
  .check(
    z.refine(notBefore('endsOn', 'startsOn'), {
      error: 'The policy ends before it starts',
      path: ['endsOn'],
    }),
  );

/** Health examination data is sensitive: stored sealed, read in clear through an audited route. */
const HealthExaminationSchema = z.strictObject({
  examinedOn: DateOnlySchema,
  reference: VisaReferenceSchema,
});

export const VisaCaseParamsSchema = z.strictObject({ visaCaseId: ObjectIdSchema });

export const VisaBoardQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  stage: z.optional(z.enum(VISA_STAGES)),
  /** One student's cases, for the Visa tab of the student record. An ID, so safe in a URL. */
  studentId: z.optional(ObjectIdSchema),
});
export const VisaHistoryQuerySchema = PageQuerySchema;
export const VisaStagesQuerySchema = z.strictObject({
  destinationCountry: z._default(z.enum(DESTINATION_COUNTRIES), 'AU'),
});

/**
 * Send only what changes. `null` clears a record. Outcomes and the lodgement
 * are recorded with the stage move, not here.
 */
export const UpdateVisaCaseBodySchema = z
  .strictObject({
    coe: z.optional(z.nullable(CoeSchema)),
    oshc: z.optional(z.nullable(OshcSchema)),
    healthExamination: z.optional(z.nullable(HealthExaminationSchema)),
    biometricsOn: z.optional(z.nullable(DateOnlySchema)),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

const PLAIN_MOVE_STAGES = [
  'evidence_gathering',
  'oshc_arranged',
  'health_examination',
  'biometrics',
  'ready_to_lodge',
  'withdrawn',
] as const satisfies readonly VisaStage[];

/**
 * A stage move, with what the move records. Lodged carries the lodgement
 * date and reference the first time (from ready to lodge); further
 * information carries its deadline; granted and refused carry the decision.
 */
export const ChangeVisaStageBodySchema = z.discriminatedUnion('stage', [
  z.strictObject({ stage: z.literal(PLAIN_MOVE_STAGES) }),
  z.strictObject({
    stage: z.literal('lodged'),
    lodgement: z.optional(
      z.strictObject({ lodgedOn: DateOnlySchema, reference: VisaReferenceSchema }),
    ),
  }),
  z.strictObject({
    stage: z.literal('further_information_requested'),
    dueOn: DateOnlySchema,
  }),
  z
    .strictObject({
      stage: z.literal('granted'),
      grantedOn: DateOnlySchema,
      visaExpiresOn: DateOnlySchema,
      conditions: z.optional(
        z.string().check(z.trim(), z.minLength(1), z.maxLength(CONDITIONS_MAX_LENGTH)),
      ),
    })
    .check(
      z.refine(notBefore('visaExpiresOn', 'grantedOn'), {
        error: 'The visa expires before it was granted',
        path: ['visaExpiresOn'],
      }),
    ),
  z.strictObject({
    stage: z.literal('refused'),
    decidedOn: DateOnlySchema,
    categories: z.array(z.enum(VISA_REFUSAL_CATEGORIES)).check(
      z.minLength(1),
      z.maxLength(VISA_REFUSAL_CATEGORIES.length),
      z.refine((list) => new Set(list).size === list.length, 'Choose each category once'),
    ),
  }),
]);

const NamedRefSchema = z.object({ id: z.string(), name: z.string() });

export const VisaCaseListItemSchema = z.object({
  id: z.string(),
  student: z.object({ id: z.string(), fullName: z.string() }),
  application: z.object({ id: z.string(), courseName: z.string(), intake: z.string() }),
  provider: NamedRefSchema,
  stage: z.enum(VISA_STAGES),
  counsellor: z.nullable(MemberRefSchema),
  documentationOfficer: z.nullable(MemberRefSchema),
  /** The request-for-information deadline, so the board can show what is due. */
  furtherInformationDueOn: z.nullable(z.string()),
  stageChangedAt: z.string(),
  updatedAt: z.string(),
});

export const VisaCaseSchema = z.object({
  ...VisaCaseListItemSchema.shape,
  destinationCountry: z.enum(DESTINATION_COUNTRIES),
  branchId: z.string(),
  /** The destination pack the case was opened with. */
  pack: z.object({ code: z.string(), version: z.string() }),
  coe: z.nullable(
    z.object({ number: z.string(), courseStartsOn: z.string(), courseEndsOn: z.string() }),
  ),
  oshc: z.nullable(
    z.object({ providerName: z.string(), startsOn: z.string(), endsOn: z.string() }),
  ),
  /** Sealed. Read it through the audited reveal route. */
  healthExamination: z.object({ isSet: z.boolean() }),
  biometricsOn: z.nullable(z.string()),
  lodgement: z.nullable(z.object({ lodgedOn: z.string(), reference: z.string() })),
  furtherInformation: z.nullable(z.object({ dueOn: z.string(), taskId: z.nullable(z.string()) })),
  grant: z.nullable(
    z.object({
      grantedOn: z.string(),
      visaExpiresOn: z.string(),
      conditions: z.nullable(z.string()),
    }),
  ),
  /** Sealed. Read it through the audited reveal route. */
  refusal: z.object({ isSet: z.boolean() }),
  openedBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
  /** Stages the signed-in person may move this case to. */
  nextStages: z.array(z.enum(VISA_STAGES)),
  /** Ready-to-lodge gates still closed. Empty once the case is past preparation. */
  lodgeGates: z.array(z.enum(VISA_LODGE_GATES)),
});

export const VisaStageChangeSchema = z.object({
  id: z.string(),
  from: z.nullable(z.enum(VISA_STAGES)),
  to: z.enum(VISA_STAGES),
  changedBy: z.nullable(MemberRefSchema),
  at: z.string(),
});

export const VisaStagesSchema = z.object({
  destinationCountry: z.enum(DESTINATION_COUNTRIES),
  pack: z.object({
    code: z.string(),
    version: z.string(),
    status: z.string(),
    nextReview: z.string(),
  }),
  stages: z.array(z.object({ code: z.enum(VISA_STAGES), name: z.string(), count: z.number() })),
});

export const VisaChangeResultSchema = z.object({
  visaCaseId: z.string(),
  studentId: z.string(),
});

export const RevealedHealthExaminationSchema = z.object({
  visaCaseId: z.string(),
  healthExamination: z.nullable(z.object({ examinedOn: z.string(), reference: z.string() })),
});

export const RevealedRefusalSchema = z.object({
  visaCaseId: z.string(),
  refusal: z.nullable(
    z.object({
      decidedOn: z.string(),
      categories: z.array(z.enum(VISA_REFUSAL_CATEGORIES)),
    }),
  ),
});

export type VisaBoardQuery = z.infer<typeof VisaBoardQuerySchema>;
export type UpdateVisaCaseBody = z.infer<typeof UpdateVisaCaseBodySchema>;
export type ChangeVisaStageBody = z.infer<typeof ChangeVisaStageBodySchema>;
export type VisaCaseListItem = z.infer<typeof VisaCaseListItemSchema>;
export type VisaCase = z.infer<typeof VisaCaseSchema>;
export type VisaStageChange = z.infer<typeof VisaStageChangeSchema>;
export type VisaStages = z.infer<typeof VisaStagesSchema>;
