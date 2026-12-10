import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import type { Role } from './permissions';
import { DateOnlySchema, MemberRefSchema, NoteTextSchema, ShortTextSchema } from './records';
import type { StageMachine } from './stage-machine';

/**
 * The compliance hub (Release 1, area 7; `docs/03-workflows.md` section 12;
 * `docs/09-compliance-and-legal.md` part 1): licences and security deposits
 * per office, the staff qualification register, the grievance register,
 * quarterly and annual reports, and the audit log viewer.
 *
 * No regulatory figure lives here. The deposit amount the regulator asks for
 * is read from the `np` pack (`np.deposit.amount`) and shown beside the
 * consultancy's own record with its source and confidence.
 */

const MS_PER_DAY = 86_400_000;

/** A licence or deposit expiring within this many days is flagged (90, 60, 30 reminders start here). */
export const EXPIRY_WARNING_DAYS = 90;

/** Where a licence or deposit stands on a given day. */
export const COMPLIANCE_DATE_STATUSES = ['missing', 'valid', 'expiring', 'expired'] as const;
export type ComplianceDateStatus = (typeof COMPLIANCE_DATE_STATUSES)[number];

/**
 * Whole days from one calendar date to another, both `YYYY-MM-DD` read as UTC.
 *
 * @returns Positive when `to` is later, 0 on the same day, negative when earlier
 */
export function daysFromTo(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / MS_PER_DAY,
  );
}

/** The UTC calendar date of a moment, `YYYY-MM-DD`. */
export function utcDateOf(moment: Date): string {
  return moment.toISOString().slice(0, 10);
}

/**
 * The status of a licence or deposit on a day. A record is valid up to and
 * including its expiry date: `expired` starts the day after. Within
 * `EXPIRY_WARNING_DAYS` days of expiry (the expiry day included) it is
 * `expiring`. A record with no expiry date (a cash deposit) stays valid.
 *
 * @param record - The current record, or null when there is none
 * @param today - `YYYY-MM-DD`
 */
export function complianceDateStatus(
  record: { expiresOn: string | null } | null,
  today: string,
): ComplianceDateStatus {
  if (record === null) return 'missing';
  if (record.expiresOn === null) return 'valid';
  const daysLeft = daysFromTo(today, record.expiresOn);
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= EXPIRY_WARNING_DAYS) return 'expiring';
  return 'valid';
}

/** Renewal reminders for a licence: 90, 60 and 30 days before expiry, and on the expiry day. */
export const LICENCE_REMINDER_THRESHOLDS = ['days_90', 'days_60', 'days_30', 'on_expiry'] as const;
export type LicenceReminderThreshold = (typeof LICENCE_REMINDER_THRESHOLDS)[number];

/** Days before expiry at which each reminder falls due. */
export const LICENCE_REMINDER_DAYS: Readonly<Record<LicenceReminderThreshold, number>> = {
  days_90: 90,
  days_60: 60,
  days_30: 30,
  on_expiry: 0,
};

/**
 * The reminder a licence is due on a day: the tightest threshold reached.
 * Looser ones are never sent later, so a licence entered 20 days before
 * expiry gets the 30-day reminder only, and a missed day is caught up.
 *
 * @param expiresOn - The licence's expiry date, `YYYY-MM-DD`
 * @param today - `YYYY-MM-DD`
 * @returns The threshold, or null when no reminder is due yet
 */
export function dueLicenceReminder(
  expiresOn: string,
  today: string,
): LicenceReminderThreshold | null {
  const daysLeft = daysFromTo(today, expiresOn);
  const reached = LICENCE_REMINDER_THRESHOLDS.filter(
    (threshold) => daysLeft <= LICENCE_REMINDER_DAYS[threshold],
  );
  return reached.at(-1) ?? null;
}

// ---------- Shared building blocks ----------

const LONG_TEXT_MAX_LENGTH = 200;
const MIN_YEAR = 1950;
const MAX_YEAR = 2100;
const MAX_LICENCE_AMOUNT_MINOR = 100_000_000_000;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

const LongLineSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(LONG_TEXT_MAX_LENGTH));

const BranchRefSchema = z.object({ id: z.string(), name: z.string() });

function endsAfterStart(body: { startsOn?: string; endsOn?: string | null }): boolean {
  if (body.startsOn === undefined || body.endsOn === undefined || body.endsOn === null) return true;
  return daysFromTo(body.startsOn, body.endsOn) > 0;
}

// ---------- Licences and deposits ----------

export const LicenceParamsSchema = z.strictObject({ licenceId: ObjectIdSchema });
export const DepositParamsSchema = z.strictObject({ depositId: ObjectIdSchema });

/** A licence as written on it. Recording one for a branch that has one is a renewal. */
export const RecordLicenceBodySchema = z
  .strictObject({
    number: ShortTextSchema,
    issuingBody: LongLineSchema,
    issuedOn: DateOnlySchema,
    expiresOn: DateOnlySchema,
  })
  .check(
    z.refine(
      (body) => endsAfterStart({ startsOn: body.issuedOn, endsOn: body.expiresOn }),
      'The expiry date must be after the issue date',
    ),
  );

/** Corrects the current licence. Send only what changes. */
export const UpdateLicenceBodySchema = z
  .strictObject({
    number: z.optional(ShortTextSchema),
    issuingBody: z.optional(LongLineSchema),
    issuedOn: z.optional(DateOnlySchema),
    expiresOn: z.optional(DateOnlySchema),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const LicenceSchema = z.object({
  id: z.string(),
  branchId: z.string(),
  number: z.string(),
  issuingBody: z.string(),
  issuedOn: z.string(),
  expiresOn: z.string(),
  /** Set once a renewal replaced it. */
  replacedAt: z.nullable(z.string()),
  recordedBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

export const DEPOSIT_FORMS = ['cash_deposit', 'bank_guarantee'] as const;
export type DepositForm = (typeof DEPOSIT_FORMS)[number];

/** The consultancy's security deposit for one office, as the bank wrote it. Amount in paisa (NPR). */
export const RecordDepositBodySchema = z
  .strictObject({
    form: z.enum(DEPOSIT_FORMS),
    bank: ShortTextSchema,
    reference: ShortTextSchema,
    amountMinor: z.int().check(z.gte(1), z.lte(MAX_LICENCE_AMOUNT_MINOR)),
    depositedOn: DateOnlySchema,
    /** The deposit form `bank_guarantee` usually has an expiry date; a cash deposit usually does not. */
    expiresOn: z.optional(z.nullable(DateOnlySchema)),
  })
  .check(
    z.refine(
      (body) => endsAfterStart({ startsOn: body.depositedOn, endsOn: body.expiresOn ?? null }),
      'The expiry date must be after the deposit date',
    ),
  );

export const UpdateDepositBodySchema = z
  .strictObject({
    form: z.optional(z.enum(DEPOSIT_FORMS)),
    bank: z.optional(ShortTextSchema),
    reference: z.optional(ShortTextSchema),
    amountMinor: z.optional(z.int().check(z.gte(1), z.lte(MAX_LICENCE_AMOUNT_MINOR))),
    depositedOn: z.optional(DateOnlySchema),
    expiresOn: z.optional(z.nullable(DateOnlySchema)),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const DepositSchema = z.object({
  id: z.string(),
  branchId: z.string(),
  form: z.enum(DEPOSIT_FORMS),
  bank: z.string(),
  reference: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  depositedOn: z.string(),
  expiresOn: z.nullable(z.string()),
  replacedAt: z.nullable(z.string()),
  recordedBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

/** One office on `/compliance/licences`: its current licence and deposit, and where each stands. */
export const BranchComplianceSchema = z.object({
  branch: BranchRefSchema,
  licence: z.nullable(LicenceSchema),
  licenceStatus: z.enum(COMPLIANCE_DATE_STATUSES),
  deposit: z.nullable(DepositSchema),
  depositStatus: z.enum(COMPLIANCE_DATE_STATUSES),
});

/**
 * What the regulator asks per office, from the source pack, shown beside the
 * consultancy's own deposit. Null amount when the pack has no settled figure.
 */
export const DepositRequirementSchema = z.object({
  figureCode: z.string(),
  labelEn: z.nullable(z.string()),
  amountMinor: z.nullable(z.number()),
  currency: z.nullable(z.string()),
  per: z.nullable(z.string()),
  sourceIds: z.array(z.string()),
  retrievedOn: z.nullable(z.string()),
  confidence: z.nullable(z.string()),
  noteEn: z.nullable(z.string()),
  packCode: z.string(),
  packVersion: z.string(),
  packNextReview: z.string(),
});

export const LicenceChangeResultSchema = z.object({ licenceId: z.string() });
export const DepositChangeResultSchema = z.object({ depositId: z.string() });

// ---------- Staff register ----------

export const QUALIFICATION_KINDS = ['degree', 'training'] as const;
export type QualificationKind = (typeof QUALIFICATION_KINDS)[number];

export const QualificationParamsSchema = z.strictObject({ qualificationId: ObjectIdSchema });

/** A degree (name, institution, year) or a counselling training (name, provider, completed on). */
export const QualificationBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('degree'),
    name: LongLineSchema,
    institution: LongLineSchema,
    year: z.int().check(z.gte(MIN_YEAR), z.lte(MAX_YEAR)),
  }),
  z.strictObject({
    kind: z.literal('training'),
    name: LongLineSchema,
    provider: LongLineSchema,
    completedOn: DateOnlySchema,
  }),
]);
export type QualificationBody = z.infer<typeof QualificationBodySchema>;

export const QualificationSchema = z.object({
  id: z.string(),
  memberId: z.string(),
  kind: z.enum(QUALIFICATION_KINDS),
  name: z.string(),
  institution: z.nullable(z.string()),
  provider: z.nullable(z.string()),
  year: z.nullable(z.number()),
  completedOn: z.nullable(z.string()),
  recordedBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

/** One colleague on `/compliance/staff`. */
export const StaffRegisterEntrySchema = z.object({
  member: MemberRefSchema,
  role: z.string(),
  branchIds: z.array(z.string()),
  qualifications: z.array(QualificationSchema),
  /** Active students they counsel. A counsellor with students and no record is flagged. */
  activeStudentCount: z.number(),
});

export const QualificationChangeResultSchema = z.object({ qualificationId: z.string() });

// ---------- Compliance documents ----------

/** What a compliance file belongs to: a licence, a deposit, a branch's premises, a qualification. */
export const COMPLIANCE_DOCUMENT_PURPOSES = [
  'licence',
  'deposit',
  'premises',
  'staff_qualification',
] as const;
export type ComplianceDocumentPurpose = (typeof COMPLIANCE_DOCUMENT_PURPOSES)[number];

/** `subjectId` is the licence, deposit, branch (premises) or qualification. */
export const ComplianceDocumentSubjectSchema = z.strictObject({
  purpose: z.enum(COMPLIANCE_DOCUMENT_PURPOSES),
  subjectId: ObjectIdSchema,
});
export type ComplianceDocumentSubject = z.infer<typeof ComplianceDocumentSubjectSchema>;

export const ComplianceDocumentListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  purpose: z.enum(COMPLIANCE_DOCUMENT_PURPOSES),
  subjectId: ObjectIdSchema,
});

export const ComplianceDocumentParamsSchema = z.strictObject({ documentId: ObjectIdSchema });

export const COMPLIANCE_UPLOAD_OUTCOMES = ['clean', 'rejected', 'pending', 'failed'] as const;

export const ComplianceUploadCompletionSchema = z.object({
  documentId: z.string(),
  outcome: z.enum(COMPLIANCE_UPLOAD_OUTCOMES),
  rejectionReason: z.nullable(z.enum(['type', 'size', 'pages', 'malware'])),
});

export const ComplianceDocumentSchema = z.object({
  id: z.string(),
  purpose: z.enum(COMPLIANCE_DOCUMENT_PURPOSES),
  subjectId: z.string(),
  status: z.enum(['pending_check', 'rejected', 'current', 'superseded']),
  format: z.nullable(z.string()),
  pages: z.nullable(z.number()),
  bytes: z.nullable(z.number()),
  sha256: z.nullable(z.string()),
  uploadedBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

// ---------- Grievances ----------

/** How a complaint reached the consultancy, as staff record it. */
export const STAFF_GRIEVANCE_CHANNELS = [
  'in_person',
  'phone',
  'email',
  'whatsapp',
  'letter',
  'other',
] as const;

/** Every channel. `portal`: the student raised it in the student portal; staff never pick it. */
export const GRIEVANCE_CHANNELS = [...STAFF_GRIEVANCE_CHANNELS, 'portal'] as const;

export const GRIEVANCE_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export type GrievanceStatus = (typeof GRIEVANCE_STATUSES)[number];

/** Grievances not yet resolved or closed: the board counts these. */
export const OPEN_GRIEVANCE_STATUSES = [
  'open',
  'in_progress',
] as const satisfies readonly GrievanceStatus[];

const GRIEVANCE_MANAGERS = ['owner', 'branch_manager'] as const satisfies readonly Role[];

/**
 * Grievance status changes and who may make each. Managers move them; the
 * assigned person adds steps only. `resolved` is reached only with a
 * resolution (the resolve route); a resolved grievance can be reopened as in
 * progress, or closed. A complaint withdrawn before resolution is closed.
 * Closed is final.
 */
export const GRIEVANCE_STATUS_MACHINE: StageMachine<GrievanceStatus> = {
  open: [
    { to: 'in_progress', roles: GRIEVANCE_MANAGERS },
    { to: 'resolved', roles: GRIEVANCE_MANAGERS },
    { to: 'closed', roles: GRIEVANCE_MANAGERS },
  ],
  in_progress: [
    { to: 'resolved', roles: GRIEVANCE_MANAGERS },
    { to: 'closed', roles: GRIEVANCE_MANAGERS },
  ],
  resolved: [
    { to: 'in_progress', roles: GRIEVANCE_MANAGERS },
    { to: 'closed', roles: GRIEVANCE_MANAGERS },
  ],
  closed: [],
};

export const GRIEVANCE_STEP_KINDS = ['note', 'status_change', 'assignment', 'resolution'] as const;

export const GrievanceParamsSchema = z.strictObject({ grievanceId: ObjectIdSchema });

/** The person who complained: a student picked by name, or a name and a contact. */
export const GrievanceComplainantSchema = z.union([
  z.strictObject({ studentId: ObjectIdSchema }),
  z.strictObject({ name: ShortTextSchema, contact: ShortTextSchema }),
]);

export const CreateGrievanceBodySchema = z.strictObject({
  receivedOn: DateOnlySchema,
  channel: z.enum(STAFF_GRIEVANCE_CHANNELS),
  /** The office that received it. Branch managers see the grievances of their offices. */
  branchId: ObjectIdSchema,
  complainant: GrievanceComplainantSchema,
  summary: NoteTextSchema,
  assignedMemberId: z.optional(ObjectIdSchema),
});

export const GrievanceListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  status: z.optional(z.enum(GRIEVANCE_STATUSES)),
});

export const AddGrievanceStepBodySchema = z.strictObject({ text: NoteTextSchema });
export const AssignGrievanceBodySchema = z.strictObject({ memberId: ObjectIdSchema });

/** Statuses the status route moves to. `resolved` needs a resolution: use the resolve route. */
export const GRIEVANCE_MANUAL_STATUSES = [
  'in_progress',
  'closed',
] as const satisfies readonly GrievanceStatus[];

export const ChangeGrievanceStatusBodySchema = z.strictObject({
  status: z.enum(GRIEVANCE_MANUAL_STATUSES),
  note: z.optional(NoteTextSchema),
});

export const ResolveGrievanceBodySchema = z.strictObject({
  resolution: NoteTextSchema,
  resolvedOn: DateOnlySchema,
});

export const GrievanceListItemSchema = z.object({
  id: z.string(),
  receivedOn: z.string(),
  channel: z.enum(GRIEVANCE_CHANNELS),
  branch: BranchRefSchema,
  status: z.enum(GRIEVANCE_STATUSES),
  assignee: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

/**
 * One grievance. A student complainant is named by ID only: whoever may see
 * the student opens their record for the name.
 */
export const GrievanceSchema = z.object({
  ...GrievanceListItemSchema.shape,
  student: z.nullable(z.object({ id: z.string() })),
  complainantName: z.nullable(z.string()),
  complainantContact: z.nullable(z.string()),
  summary: z.string(),
  resolution: z.nullable(z.string()),
  resolvedOn: z.nullable(z.string()),
  resolvedBy: z.nullable(MemberRefSchema),
  recordedBy: z.nullable(MemberRefSchema),
  nextStatuses: z.array(z.enum(GRIEVANCE_STATUSES)),
});

export const GrievanceStepSchema = z.object({
  id: z.string(),
  kind: z.enum(GRIEVANCE_STEP_KINDS),
  text: z.nullable(z.string()),
  fromStatus: z.nullable(z.enum(GRIEVANCE_STATUSES)),
  toStatus: z.nullable(z.enum(GRIEVANCE_STATUSES)),
  assignee: z.nullable(MemberRefSchema),
  by: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

export const GrievanceChangeResultSchema = z.object({ grievanceId: z.string() });

// ---------- Board ----------

export const COMPLIANCE_FLAG_CODES = [
  'students_without_signed_agreement',
  'invoices_outstanding_over_30_days',
  'counsellors_without_qualification',
  'open_grievances',
  'licence_missing',
  'licence_expiring',
  'licence_expired',
  'deposit_missing',
  'deposit_expiring',
  'deposit_expired',
] as const;
export type ComplianceFlagCode = (typeof COMPLIANCE_FLAG_CODES)[number];

/** An invoice with money outstanding this many days after issue is flagged. */
export const OUTSTANDING_INVOICE_FLAG_DAYS = 30;

export const COMPLIANCE_RECORD_TYPES = [
  'student',
  'invoice',
  'member',
  'grievance',
  'branch',
] as const;

/**
 * A record behind a flag, for a link. Labels are invoice numbers, colleague
 * and office names; students and grievances are IDs only.
 */
export const ComplianceRecordRefSchema = z.object({
  type: z.enum(COMPLIANCE_RECORD_TYPES),
  id: z.string(),
  label: z.nullable(z.string()),
});

export const ComplianceFlagSchema = z.object({
  code: z.enum(COMPLIANCE_FLAG_CODES),
  count: z.number(),
  /** True when the count stopped at the scan limit: the real number is at least `count`. */
  partial: z.boolean(),
  /** The first few records, for links. */
  records: z.array(ComplianceRecordRefSchema),
});

/** `/compliance`: computed when it loads, never stored. */
export const ComplianceBoardSchema = z.object({
  today: z.string(),
  flags: z.array(ComplianceFlagSchema),
  branches: z.array(
    z.object({
      branch: BranchRefSchema,
      licenceStatus: z.enum(COMPLIANCE_DATE_STATUSES),
      licenceExpiresOn: z.nullable(z.string()),
      depositStatus: z.enum(COMPLIANCE_DATE_STATUSES),
      depositExpiresOn: z.nullable(z.string()),
    }),
  ),
});

// ---------- Reports ----------

export const COMPLIANCE_REPORT_KINDS = ['quarterly', 'annual'] as const;

/** A report covers at most this many days: a year, leap day included. */
export const MAX_REPORT_PERIOD_DAYS = 366;
const MAX_INCOME_LINES = 10;

function periodIsValid(body: { periodStart: string; periodEnd: string }): boolean {
  const days = daysFromTo(body.periodStart, body.periodEnd);
  return days >= 0 && days < MAX_REPORT_PERIOD_DAYS;
}
const PERIOD_MESSAGE = `The period must end on or after its start, and cover at most ${String(MAX_REPORT_PERIOD_DAYS)} days`;

/** A period by its AD start and end dates, both included. No BS quarter boundaries. */
export const ReportPeriodQuerySchema = z
  .strictObject({
    kind: z.enum(COMPLIANCE_REPORT_KINDS),
    periodStart: DateOnlySchema,
    periodEnd: DateOnlySchema,
  })
  .check(z.refine(periodIsValid, PERIOD_MESSAGE));

/** Income from foreign institutions, typed by the owner (commissions are Release 2). */
export const ReportIncomeLineSchema = z.strictObject({
  currency: z.string().check(z.regex(CURRENCY_PATTERN, 'Expected a currency code such as NPR')),
  receivedMinor: z.int().check(z.gte(0), z.lte(MAX_LICENCE_AMOUNT_MINOR)),
  outstandingMinor: z.int().check(z.gte(0), z.lte(MAX_LICENCE_AMOUNT_MINOR)),
});

export const CreateReportBodySchema = z
  .strictObject({
    kind: z.enum(COMPLIANCE_REPORT_KINDS),
    periodStart: DateOnlySchema,
    periodEnd: DateOnlySchema,
    income: z.array(ReportIncomeLineSchema).check(z.maxLength(MAX_INCOME_LINES)),
  })
  .check(
    z.refine(periodIsValid, PERIOD_MESSAGE),
    z.refine(
      (body) => new Set(body.income.map((line) => line.currency)).size === body.income.length,
      'One income line per currency',
    ),
  );

export const ReportStudentSentSchema = z.object({
  studentName: z.string(),
  destinationCountry: z.string(),
  institution: z.string(),
  /** The level the student is studying at, as recorded on the student. Null when not set. */
  level: z.nullable(z.string()),
  course: z.string(),
  grantedOn: z.string(),
});

export const ReportRemittanceSchema = z.object({
  paidOn: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  bank: z.string(),
  institution: z.string(),
});

export const ReportContentSchema = z.object({
  studentsSent: z.array(ReportStudentSentSchema),
  remittances: z.array(ReportRemittanceSchema),
  remittanceTotals: z.array(z.object({ currency: z.string(), amountMinor: z.number() })),
  income: z.array(
    z.object({ currency: z.string(), receivedMinor: z.number(), outstandingMinor: z.number() }),
  ),
});
export type ReportContent = z.infer<typeof ReportContentSchema>;

export const ReportPreviewSchema = z.object({
  kind: z.enum(COMPLIANCE_REPORT_KINDS),
  periodStart: z.string(),
  periodEnd: z.string(),
  content: ReportContentSchema,
});

export const ReportParamsSchema = z.strictObject({ reportId: ObjectIdSchema });

export const ReportListItemSchema = z.object({
  id: z.string(),
  kind: z.enum(COMPLIANCE_REPORT_KINDS),
  periodStart: z.string(),
  periodEnd: z.string(),
  studentsSentCount: z.number(),
  remittanceCount: z.number(),
  submittedOn: z.nullable(z.string()),
  createdBy: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

export const ComplianceReportSchema = z.object({
  ...ReportListItemSchema.shape,
  content: ReportContentSchema,
  submissionReference: z.nullable(z.string()),
  submittedBy: z.nullable(MemberRefSchema),
});

export const MarkReportSubmittedBodySchema = z.strictObject({
  submittedOn: DateOnlySchema,
  submissionReference: ShortTextSchema,
});

export const ReportChangeResultSchema = z.object({ reportId: z.string() });

/** A period for the fee ledger export: invoices issued, receipts, refunds and remittances paid. */
export const LedgerPeriodBodySchema = z
  .strictObject({ periodStart: DateOnlySchema, periodEnd: DateOnlySchema })
  .check(z.refine(periodIsValid, PERIOD_MESSAGE));

/** Exports are capped: a larger set says so and asks for a narrower filter. */
export const MAX_EXPORT_ROWS = 10_000;

/** A CSV file, returned in the body. Its name holds dates and IDs only. */
export const CsvExportSchema = z.object({
  fileName: z.string(),
  csv: z.string(),
  rowCount: z.number(),
  /** True when more rows matched than `MAX_EXPORT_ROWS`; only the first are in the file. */
  truncated: z.boolean(),
});
