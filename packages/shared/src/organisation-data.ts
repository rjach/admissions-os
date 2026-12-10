import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { MemberRefSchema } from './records';

/**
 * The organisation's security and data settings (`/settings/security`,
 * `/settings/data`) and its own export and deletion requests (Release 1,
 * area 11). Rules: docs/12-platform-admin.md, "Data requests"; the plan rows
 * in .rstack/plans/release-1.md, area 11.
 */

// ---------- Security settings ----------

/** The staff idle timeouts an owner may choose, in hours. Never longer than the default. */
export const STAFF_IDLE_TIMEOUT_HOURS_OPTIONS = [1, 4, 8, 12] as const;
export type StaffIdleTimeoutHours = (typeof STAFF_IDLE_TIMEOUT_HOURS_OPTIONS)[number];
/** The default for everyone (docs/08-security-soc2.md). An owner can only shorten it. */
export const DEFAULT_STAFF_IDLE_TIMEOUT_HOURS: StaffIdleTimeoutHours = 12;

/** Email domains an owner may list for new invites. */
export const MAX_ALLOWED_EMAIL_DOMAINS = 10;
const DOMAIN_MAX_LENGTH = 253;
// Lowercase hostname labels of 1 to 63 characters, at least two, the last starting with a
// letter. No wildcard, no port, no trailing dot.
const DOMAIN_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** One email domain, such as `consultancy.com.np`. Trimmed and lowercased before the check. */
export const EmailDomainSchema = z
  .string()
  .check(
    z.trim(),
    z.toLowerCase(),
    z.minLength(1),
    z.maxLength(DOMAIN_MAX_LENGTH),
    z.regex(DOMAIN_PATTERN, 'Expected a domain such as consultancy.com.np, without @ or *'),
  );

/**
 * Free email providers anyone can sign up to. Listing one as an allowed
 * invite domain would let an invite go to anybody, so the staff app's form
 * and the API both refuse these. A short list, not a complete one: the form's
 * hint says the rule for the rest.
 */
export const FREE_EMAIL_DOMAINS: readonly string[] = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
];

/**
 * Whether a domain is one of the free providers we refuse.
 *
 * @param domain - A domain already trimmed and lowercased by `EmailDomainSchema`
 */
export function isFreeEmailDomain(domain: string): boolean {
  return FREE_EMAIL_DOMAINS.includes(domain);
}

/** A domain an owner may list for invites: a valid domain that is not a free provider. */
const AllowedEmailDomainSchema = EmailDomainSchema.check(
  z.refine(
    (domain) => !isFreeEmailDomain(domain),
    'A free email provider cannot be listed: anyone with an address there could be invited',
  ),
);

export const StaffIdleTimeoutHoursSchema = z.literal(STAFF_IDLE_TIMEOUT_HOURS_OPTIONS);

/**
 * Whether a stored or chosen value is one of the allowed timeouts.
 *
 * @param hours - The value to check
 * @returns true only for 1, 4, 8 or 12
 */
export function isStaffIdleTimeoutHours(hours: unknown): hours is StaffIdleTimeoutHours {
  return STAFF_IDLE_TIMEOUT_HOURS_OPTIONS.some((option) => option === hours);
}

/**
 * The domain part of an email address, lowercased.
 *
 * @param email - An address already validated as an email
 * @returns The text after the last `@`
 */
export function emailDomainOf(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).toLowerCase();
}

/**
 * Whether an invite to this address is allowed by the organisation's list.
 * An empty list allows every domain.
 *
 * @param email - The invited address
 * @param allowedDomains - The owner's list, lowercase
 */
export function isEmailDomainAllowed(email: string, allowedDomains: readonly string[]): boolean {
  if (allowedDomains.length === 0) return true;
  return allowedDomains.includes(emailDomainOf(email));
}

/** A PUT replaces both settings. */
export const UpdateSecuritySettingsBodySchema = z.strictObject({
  staffIdleTimeoutHours: StaffIdleTimeoutHoursSchema,
  allowedEmailDomains: z.array(AllowedEmailDomainSchema).check(
    z.maxLength(MAX_ALLOWED_EMAIL_DOMAINS),
    z.refine(
      (domains) => new Set(domains).size === domains.length,
      'Each domain may be listed once',
    ),
  ),
});

export const SecuritySettingsSchema = z.object({
  /** Two-factor is required for every staff member. There is no setting to turn it off. */
  twoFactorRequired: z.literal(true),
  staffIdleTimeoutHours: StaffIdleTimeoutHoursSchema,
  defaultStaffIdleTimeoutHours: StaffIdleTimeoutHoursSchema,
  /** Empty: invites to any domain. */
  allowedEmailDomains: z.array(z.string()),
  /** Students' correction and deletion requests still open (`/settings/data` lists them). */
  openStudentDataRequests: z.number(),
  /** The organisation's own export and deletion requests not yet finished. */
  openOrganisationDataRequests: z.number(),
});

export const SecuritySettingsChangeResultSchema = z.object({ organisationId: z.string() });

// ---------- Organisation data requests ----------

export const ORGANISATION_DATA_REQUEST_KINDS = ['export', 'deletion'] as const;
export const ORGANISATION_DATA_REQUEST_STATUSES = [
  'requested',
  'in_progress',
  'ready',
  'completed',
  'withdrawn',
  'failed',
] as const;
export type OrganisationDataRequestKind = (typeof ORGANISATION_DATA_REQUEST_KINDS)[number];
export type OrganisationDataRequestStatus = (typeof ORGANISATION_DATA_REQUEST_STATUSES)[number];

/** Not yet delivered: counted as open, and overdue once past the due date. */
export const OPEN_ORGANISATION_DATA_REQUEST_STATUSES = [
  'requested',
  'in_progress',
] as const satisfies readonly OrganisationDataRequestStatus[];

/** Days from a request to its due date: our own commitment, not a legal figure (plan, area 11). */
export const ORGANISATION_DATA_REQUEST_DUE_DAYS = 30;
/** Days an export file is kept once ready. Deleted after, and no link is given. */
export const ORGANISATION_EXPORT_KEEP_DAYS = 7;

/**
 * Every allowed status change. An export moves requested, in progress, ready,
 * then completed when its file is deleted, or failed. A deletion request is
 * withdrawn by the owner while open, or completed by the retention service
 * once it exists (not built).
 */
export const ORGANISATION_DATA_REQUEST_TRANSITIONS: Readonly<
  Record<
    OrganisationDataRequestKind,
    Readonly<Record<OrganisationDataRequestStatus, readonly OrganisationDataRequestStatus[]>>
  >
> = {
  export: {
    requested: ['in_progress', 'failed'],
    in_progress: ['in_progress', 'ready', 'failed'],
    ready: ['completed'],
    completed: [],
    withdrawn: [],
    failed: [],
  },
  deletion: {
    requested: ['withdrawn', 'completed'],
    in_progress: [],
    ready: [],
    completed: [],
    withdrawn: [],
    failed: [],
  },
};

/**
 * Whether a request of a kind may move between two statuses.
 *
 * @returns true only when the table lists the move
 */
export function canMoveOrganisationDataRequest(
  kind: OrganisationDataRequestKind,
  from: OrganisationDataRequestStatus,
  to: OrganisationDataRequestStatus,
): boolean {
  return ORGANISATION_DATA_REQUEST_TRANSITIONS[kind][from].includes(to);
}

/**
 * Whether a request is past its due date and not yet delivered.
 *
 * @param request - Its status and due date
 * @param now - The current time
 */
export function isOrganisationDataRequestOverdue(
  request: { status: OrganisationDataRequestStatus; dueAt: Date },
  now: Date,
): boolean {
  const open: readonly OrganisationDataRequestStatus[] = OPEN_ORGANISATION_DATA_REQUEST_STATUSES;
  return open.includes(request.status) && request.dueAt.getTime() < now.getTime();
}

const ORGANISATION_NAME_MAX_LENGTH = 200;

/** The owner types the organisation's name exactly, to show they mean it. */
export const RequestOrganisationDeletionBodySchema = z.strictObject({
  confirmOrganisationName: z
    .string()
    .check(z.trim(), z.minLength(1), z.maxLength(ORGANISATION_NAME_MAX_LENGTH)),
});

/**
 * `POST /organisation-data-requests/export`. Sealed values are left out unless the
 * owner ticks `includeSealedValues` and types the organisation's name again
 * (founder, 10 December 2026). Included, they are decrypted into the zip's
 * `sealed/` folder, and the request is audited and alerted as a sensitive export.
 */
export const RequestOrganisationExportBodySchema = z.strictObject({
  includeSealedValues: z._default(z.boolean(), false),
  /** Required when `includeSealedValues` is true: the organisation's name, exactly. */
  confirmOrganisationName: z.optional(
    z.string().check(z.trim(), z.minLength(1), z.maxLength(ORGANISATION_NAME_MAX_LENGTH)),
  ),
});

export type RequestOrganisationExportBody = z.infer<typeof RequestOrganisationExportBodySchema>;

/** The route's input: a request with no body asks for an export without sealed values. */
export const RequestOrganisationExportInputSchema = z.optional(RequestOrganisationExportBodySchema);

/** The zip folder that holds sealed values in clear, when the owner included them. */
export const ORGANISATION_EXPORT_SEALED_FOLDER = 'sealed';

export const OrganisationDataRequestParamsSchema = z.strictObject({ requestId: ObjectIdSchema });

export const OrganisationDataRequestListQuerySchema = PageQuerySchema;

export const OrganisationExportFileSchema = z.object({
  bytes: z.number(),
  readyAt: z.string(),
  /** No link is given after this, and the file is deleted. */
  expiresAt: z.string(),
});

/** A request as the owner sees it. */
export const OrganisationDataRequestSchema = z.object({
  id: z.string(),
  kind: z.enum(ORGANISATION_DATA_REQUEST_KINDS),
  status: z.enum(ORGANISATION_DATA_REQUEST_STATUSES),
  requestedBy: z.nullable(MemberRefSchema),
  requestedAt: z.string(),
  dueAt: z.string(),
  overdue: z.boolean(),
  /** Set while an export's file can be downloaded. */
  exportFile: z.nullable(OrganisationExportFileSchema),
  /** True when the owner asked for sealed values in clear. False for deletion requests. */
  includesSealedValues: z.boolean(),
  /** A plain code when an export failed. */
  failureCode: z.nullable(z.string()),
  withdrawnAt: z.nullable(z.string()),
});

export const OrganisationDataRequestPageSchema = z.object({
  items: z.array(OrganisationDataRequestSchema),
  nextCursor: z.nullable(z.string()),
});

export const OrganisationDataRequestChangeResultSchema = z.object({ requestId: z.string() });

/**
 * How long a link to the export file works. The API asks storage for a link
 * of this length (storage caps every link at 300 seconds); the staff app says
 * it from this. Change it here only.
 */
export const ORGANISATION_EXPORT_LINK_SECONDS = 300;

/** A link to the export file. It works for ORGANISATION_EXPORT_LINK_SECONDS; never store or send it. */
export const OrganisationExportLinkSchema = z.object({
  requestId: z.string(),
  url: z.string(),
  expiresInSeconds: z.number(),
});

// ---------- What the full export leaves out ----------

/**
 * Each kind of thing the full export leaves out, in plain words with the
 * reason. The API's export manifest maps every excluded record type and field
 * to one of these and writes the reason into the zip's `manifest.json`; the
 * staff app lists them on `/settings/data`. One list, so the two cannot drift.
 */
export const ORGANISATION_EXPORT_EXCLUSION_KINDS = [
  'sealed_sensitive',
  'unchecked_files',
  'hashed_secret',
  'sealed_credential',
  'sealed_transient',
  'our_billing',
  'work_queue',
  'our_staff',
] as const;
export type OrganisationExportExclusionKind = (typeof ORGANISATION_EXPORT_EXCLUSION_KINDS)[number];

export interface OrganisationExportExclusion {
  /** What is left out. */
  what: string;
  /** Why, and where to find it instead when it can be found. */
  why: string;
}

export const ORGANISATION_EXPORT_EXCLUSIONS: Readonly<
  Record<OrganisationExportExclusionKind, OrganisationExportExclusion>
> = {
  sealed_sensitive: {
    what: 'Sensitive values kept sealed: dates of birth, passport numbers, visa history, health examinations, visa refusals, funds amounts, the student facts behind document checklists, and what was read from documents.',
    why: 'They are not written into the record files. Dates of birth, passport numbers and what was read from documents usually also appear in the uploaded document files. Visa refusals, health examinations, funds amounts, visa history and checklist facts are in no document file: they can be read only in Admissions OS, through the recorded reveal, unless the owner includes sealed values when asking for the export. Then they are written in clear to the sealed folder of the zip.',
  },
  unchecked_files: {
    what: 'Document files still being checked, or rejected by the check.',
    why: 'Only files that passed the upload check are exported. The records of those documents are in the export.',
  },
  hashed_secret: {
    what: 'Sign-in secrets and one-time codes.',
    why: 'They are stored only as hashes, which are of no use outside Admissions OS.',
  },
  sealed_credential: {
    what: 'Your WhatsApp connection credential.',
    why: 'It is a credential for another service, sealed with its own key, and is never exported.',
  },
  sealed_transient: {
    what: 'Sealed copies of incoming WhatsApp data waiting to be processed, and the fingerprints used to ignore a delivery sent twice.',
    why: 'They are used only to process each delivery once. The messages themselves are in the export.',
  },
  our_billing: {
    what: 'Admissions OS’s own billing records about your organisation, with our internal notes and draft invoices.',
    why: 'They are our records. Your plan, issued invoices, payments and credit notes are on the billing page.',
  },
  work_queue: {
    what: 'Admissions OS’s background work queue.',
    why: 'It holds record IDs, attempts and timing only, nothing your organisation entered.',
  },
  our_staff: {
    what: 'Which person at Admissions OS asked for support access.',
    why: 'Our staff are not named to organisations. The request itself, with its reason and times, is in the export.',
  },
};

// ---------- Admin: data requests across organisations ----------

export const AdminOrganisationDataRequestListQuerySchema = z.strictObject({
  organisationId: z.optional(ObjectIdSchema),
  kind: z.optional(z.enum(ORGANISATION_DATA_REQUEST_KINDS)),
  status: z.optional(z.enum(ORGANISATION_DATA_REQUEST_STATUSES)),
  cursor: z.optional(ObjectIdSchema),
  limit: PageQuerySchema.shape.limit,
});

/** What Admissions OS sees: the request, never its file or a student's request. */
export const AdminOrganisationDataRequestSchema = z.object({
  id: z.string(),
  organisationId: z.string(),
  organisationName: z.string(),
  kind: z.enum(ORGANISATION_DATA_REQUEST_KINDS),
  status: z.enum(ORGANISATION_DATA_REQUEST_STATUSES),
  requestedAt: z.string(),
  dueAt: z.string(),
  overdue: z.boolean(),
});

export const AdminOrganisationDataRequestPageSchema = z.object({
  items: z.array(AdminOrganisationDataRequestSchema),
  nextCursor: z.nullable(z.string()),
});

// ---------- Retention schedule (read only in Release 1) ----------

/**
 * Where the schedule comes from, as the owner reads it on `/settings/data`.
 * Plain words for a customer: no internal file names or references. For us,
 * the schedule is the "Retention" table in docs/04-data-model.md as of
 * 10 December 2026, still to be confirmed with counsel. It is our default
 * policy, not a country rule, so it is kept here rather than in a country pack.
 */
export const RETENTION_SCHEDULE_SOURCE =
  'Admissions OS retention schedule, 10 December 2026. These are our default periods and may change after legal review.';

export const RetentionRowSchema = z.object({
  record: z.string(),
  keep: z.string(),
  then: z.string(),
});

export const RetentionScheduleSchema = z.object({
  source: z.string(),
  /** False until the retention service exists: nothing is deleted automatically yet. */
  enforced: z.boolean(),
  /** Per-organisation changes are not offered in Release 1. */
  editable: z.boolean(),
  rows: z.array(RetentionRowSchema),
});

export type RetentionRow = z.infer<typeof RetentionRowSchema>;

/**
 * The rows `/settings/data` shows: records the consultancy holds, from the
 * table in docs/04-data-model.md without our model names. Change both together.
 */
export const RETENTION_SCHEDULE: readonly RetentionRow[] = [
  {
    record: 'Leads that never onboarded',
    keep: '12 months after last contact',
    then: 'Delete',
  },
  {
    record: 'Student records and documents',
    keep: 'While abroad, plus 2 years',
    then: 'Delete documents, keep a minimal record',
  },
  {
    record: 'Uploaded documents, rejected uploads, findings, AI readings of documents',
    keep: "With the student's documents",
    then: 'Delete with the documents',
  },
  { record: 'Fee receipts and invoices', keep: 'At least 5 years', then: 'Delete' },
  {
    record: 'Refunds',
    keep: 'At least 5 years after the decision or payment, with the receipts',
    then: 'Delete',
  },
  {
    record: 'Service agreements, including void ones, and the signed copy',
    keep: '7 years',
    then: 'Delete',
  },
  { record: 'Audit events', keep: '7 years', then: 'Archive' },
  {
    record: 'WhatsApp message content',
    keep: '24 months',
    then: 'Delete, keep metadata',
  },
  { record: 'AI run metadata', keep: '13 months', then: 'Delete' },
  {
    record: 'Consent records, withdrawn ones included',
    keep: 'With the student record (the evidence of consent)',
    then: 'Keep with the minimal record',
  },
  {
    record: 'Correction and deletion requests, decided ones included',
    keep: '7 years, as evidence of how the request was handled',
    then: 'Delete',
  },
  {
    record: 'Grievances and their steps',
    keep: '7 years after closing or resolution (default; confirm with counsel)',
    then: 'Delete',
  },
  {
    record: 'Compliance reports (snapshots)',
    keep: '7 years after the period ends (default; confirm with counsel)',
    then: 'Delete',
  },
  {
    record: 'Organisation export and deletion requests',
    keep: '7 years, as evidence of how the request was handled',
    then: 'Delete',
  },
  {
    record: 'Organisation export files',
    keep: '7 days after the export is ready',
    then: 'Delete',
  },
];

export type SecuritySettings = z.infer<typeof SecuritySettingsSchema>;
export type UpdateSecuritySettingsBody = z.infer<typeof UpdateSecuritySettingsBodySchema>;
export type RequestOrganisationDeletionBody = z.infer<typeof RequestOrganisationDeletionBodySchema>;
export type OrganisationDataRequest = z.infer<typeof OrganisationDataRequestSchema>;
export type OrganisationExportLink = z.infer<typeof OrganisationExportLinkSchema>;
export type AdminOrganisationDataRequestListQuery = z.infer<
  typeof AdminOrganisationDataRequestListQuerySchema
>;
export type AdminOrganisationDataRequest = z.infer<typeof AdminOrganisationDataRequestSchema>;
export type RetentionSchedule = z.infer<typeof RetentionScheduleSchema>;
