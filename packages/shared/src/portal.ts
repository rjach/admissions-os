import * as z from 'zod/mini';
import { APPLICATION_STAGES } from './applications';
import { EmailSchema, PersonNameSchema } from './auth';
import { CHECKLIST_ITEM_STATUSES } from './documents';
import { INVOICE_PAYMENT_STATUSES, PAYMENT_CHANNELS, RECEIPT_STATES } from './fees';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { DateOnlySchema, MemberRefSchema, PREFERRED_LANGUAGES } from './records';
import { STUDENT_STAGES } from './students';
import { VISA_STAGES } from './visa';
import { MESSAGE_DIRECTIONS, MESSAGE_TYPES } from './whatsapp';

/**
 * The student portal (Release 1, area 8): invites, one-time code sign-in,
 * consent, and what staff see of it on the student record. Decisions are in
 * `.rstack/plans/release-1.md`, area 8.
 */

const PORTAL_TOKEN_MAX_LENGTH = 200;
const ONE_TIME_CODE_PATTERN = /^\d{6}$/;
const NOTICE_VERSION_MAX_LENGTH = 40;

export const PORTAL_ACCOUNT_STATUSES = ['invited', 'active', 'disabled'] as const;
export const CONSENT_GIVERS = ['student', 'guardian'] as const;
export const CONSENT_CHANNELS = ['portal', 'paper'] as const;

const PortalTokenSchema = z.string().check(z.minLength(1), z.maxLength(PORTAL_TOKEN_MAX_LENGTH));

/** Six digits sent to the student's email. */
export const OneTimeCodeSchema = z
  .string()
  .check(z.regex(ONE_TIME_CODE_PATTERN, 'Expected six digits'));

// ---------- Staff side ----------

/**
 * Returned once, when staff invite a student or send the invite again. The
 * link holds the secret in its fragment, so it never reaches a server log.
 * Staff pass it on themselves; there is no email vendor yet.
 */
export const PortalInviteResultSchema = z.object({
  studentId: z.string(),
  accountId: z.string(),
  inviteUrl: z.optional(z.string()),
  emailStatus: z.optional(z.enum(['queued', 'accepted', 'rejected', 'unknown'])),
  expiresAt: z.string(),
});

/** A consent record as staff read it. IDs and ticks only, plus the guardian's name. */
export const ConsentSummarySchema = z.object({
  id: z.string(),
  noticeVersion: z.string(),
  servicePurposeAccepted: z.boolean(),
  crossBorderAccepted: z.boolean(),
  aiReadingAccepted: z.boolean(),
  givenBy: z.enum(CONSENT_GIVERS),
  channel: z.enum(CONSENT_CHANNELS),
  acceptedAt: z.string(),
  /** Null while the consent stands. */
  withdrawnAt: z.nullable(z.string()),
});

/** The portal panel on the student record. */
export const StudentPortalStatusSchema = z.object({
  studentId: z.string(),
  /** Null until the student is first invited. */
  account: z.nullable(
    z.object({
      id: z.string(),
      status: z.enum(PORTAL_ACCOUNT_STATUSES),
      /** While invited: when the current link stops working. */
      inviteExpiresAt: z.nullable(z.string()),
      lastSignInAt: z.nullable(z.string()),
    }),
  ),
  /**
   * The organisation's portal sign-in page, `<portal>/sign-in/<orgId>`. Not a
   * secret: every sign-in still needs a code sent to the student's email. Null
   * when there is no account or the portal is not configured.
   */
  signInUrl: z.nullable(z.string()),
  /** The latest consent record, withdrawn or not. Null when none is recorded. */
  consent: z.nullable(ConsentSummarySchema),
  /** Whether the latest record stands: the onboarding gate and AI reading need it. */
  hasCurrentConsent: z.boolean(),
  /** The notice in force now. A consent to an older version still counts until renewed. */
  currentNoticeVersion: z.string(),
});

export const PortalAccountChangeResultSchema = z.object({
  studentId: z.string(),
  accountId: z.string(),
  status: z.enum(PORTAL_ACCOUNT_STATUSES),
});

const ConsentTicksShape = {
  noticeVersion: z.string().check(z.minLength(1), z.maxLength(NOTICE_VERSION_MAX_LENGTH)),
  /** Required: the service cannot run without it. */
  servicePurposeAccepted: z.literal(true),
  /** Required, and a separate tick: the data goes to Australia. */
  crossBorderAccepted: z.literal(true),
  /** Optional: AI reading of documents. */
  aiReadingAccepted: z.boolean(),
  givenBy: z.enum(CONSENT_GIVERS),
  /** Personal data. Required when a guardian gives consent, and only then. */
  guardianName: z.optional(PersonNameSchema),
};

function guardianNameMatches(body: {
  givenBy: (typeof CONSENT_GIVERS)[number];
  guardianName?: string | undefined;
}): boolean {
  return (body.givenBy === 'guardian') === (body.guardianName !== undefined);
}

const GUARDIAN_NAME_RULE = 'A guardian name is needed when a guardian gives consent, and only then';

/** Consent given in the portal. */
export const GiveConsentBodySchema = z
  .strictObject(ConsentTicksShape)
  .check(z.refine(guardianNameMatches, { error: GUARDIAN_NAME_RULE, path: ['guardianName'] }));

/** Consent given on paper, recorded by staff. The paper itself stays with the consultancy. */
export const RecordPaperConsentBodySchema = GiveConsentBodySchema;

/**
 * The issue path of a consent refused because the student, under 18 by their
 * recorded date of birth, gave it themselves. A parent or guardian gives it.
 */
export const CONSENT_GIVEN_BY_PATH = 'body.givenBy';

/** Changes only the AI reading choice of the current consent, from the portal. */
export const ChangeAiReadingBodySchema = z.strictObject({ aiReadingAccepted: z.boolean() });

export const ConsentChangeResultSchema = z.object({
  studentId: z.string(),
  consentId: z.string(),
});

// ---------- Portal side ----------

export const PortalInviteStartBodySchema = z.strictObject({ token: PortalTokenSchema });

export const PortalInviteVerifyBodySchema = z.strictObject({
  token: PortalTokenSchema,
  code: OneTimeCodeSchema,
});

/** Where the code went, masked: `n•••@synthetic.invalid`. */
export const PortalCodeSentResultSchema = z.object({
  maskedEmail: z.string(),
  expiresAt: z.string(),
});

/**
 * `organisationId` names where to look, from the sign-in link `/sign-in/<orgId>`.
 * It grants nothing: the session's organisation is read from the session record.
 */
export const PortalSignInStartBodySchema = z.strictObject({
  organisationId: ObjectIdSchema,
  email: EmailSchema,
});

export const PortalSignInVerifyBodySchema = z.strictObject({
  organisationId: ObjectIdSchema,
  email: EmailSchema,
  code: OneTimeCodeSchema,
});

/** The same answer whether or not an account exists, so nobody can test an email. */
export const PortalSignInStartResultSchema = z.object({ next: z.literal('enter_code') });

export const PortalSignedInResultSchema = z.object({ next: z.literal('home') });

export const PortalSignedOutResultSchema = z.object({ next: z.literal('sign_in') });

export const PortalMeSchema = z.object({
  /** For the greeting only. */
  firstName: z.string(),
  preferredLanguage: z.enum(PREFERRED_LANGUAGES),
  organisationName: z.string(),
  /**
   * The student's own way back in: `<portal>/sign-in/<orgId>`. Only the path
   * when the API has no portal origin configured. Not a secret: sign-in needs
   * a code sent to the student's email.
   */
  signInUrl: z.string(),
  stage: z.enum(STUDENT_STAGES),
  consent: z.object({
    /** Whether a consent stands. Without it the file cannot move on and AI does not read. */
    current: z.boolean(),
    /** The version the standing consent was given to, or null. */
    noticeVersion: z.nullable(z.string()),
    aiReadingAccepted: z.boolean(),
    /** The version in force now. Differs from `noticeVersion` when the notice changed since. */
    currentNoticeVersion: z.string(),
  }),
});

export const ConsentNoticeSchema = z.object({
  version: z.string(),
  language: z.literal('en'),
  title: z.string(),
  sections: z.array(z.object({ heading: z.string(), paragraphs: z.array(z.string()) })),
});

export type PortalInviteResult = z.infer<typeof PortalInviteResultSchema>;
export type StudentPortalStatus = z.infer<typeof StudentPortalStatusSchema>;
export type ConsentSummary = z.infer<typeof ConsentSummarySchema>;
export type GiveConsentBody = z.infer<typeof GiveConsentBodySchema>;
export type ChangeAiReadingBody = z.infer<typeof ChangeAiReadingBodySchema>;
export type PortalMe = z.infer<typeof PortalMeSchema>;
export type ConsentNotice = z.infer<typeof ConsentNoticeSchema>;
export type PortalAccountStatus = (typeof PORTAL_ACCOUNT_STATUSES)[number];

// ---------- Part 2: what the signed-in student reads and does ----------
// Every portal route acts on the session's own student. No input below carries a student or
// organisation ID: a record is named only by its own ID, and one of another student is not found.

const PROFILE_TEXT_MAX_LENGTH = 200;
const PHONE_AS_WRITTEN_MAX_LENGTH = 40;
const REFUSAL_NOTE_MAX_LENGTH = 1000;
/** Messages, complaints, data requests and decisions: free text up to this length. */
export const PORTAL_TEXT_MAX_LENGTH = 2000;
const EARLIEST_YEAR = 1950;
const LATEST_YEAR = 2100;
const WHOLE_NUMBER_STEP = 1;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The most entries each profile list holds. A request with more is refused. */
export const PROFILE_LIST_LIMITS = {
  sponsors: 10,
  education: 10,
  work: 20,
  tests: 10,
  travel: 30,
  visaHistory: 20,
} as const;

const ProfileTextSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(PROFILE_TEXT_MAX_LENGTH));
const PhoneAsWrittenSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(PHONE_AS_WRITTEN_MAX_LENGTH));
const YearSchema = z
  .number()
  .check(z.multipleOf(WHOLE_NUMBER_STEP), z.gte(EARLIEST_YEAR), z.lte(LATEST_YEAR));
const MonthSchema = z.string().check(z.regex(MONTH_PATTERN, 'Expected a month as YYYY-MM'));
/** Free text the student or staff write in the portal's help, privacy and complaint pages. */
export const PortalTextSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(PORTAL_TEXT_MAX_LENGTH));

export const VISA_HISTORY_OUTCOMES = ['granted', 'refused', 'withdrawn'] as const;

/** Each list entry as the student writes it. Personal data, stored as written. */
const SponsorShape = {
  name: PersonNameSchema,
  relationship: ProfileTextSchema,
  phone: PhoneAsWrittenSchema,
};
const EducationShape = {
  level: ProfileTextSchema,
  institution: ProfileTextSchema,
  /** Null while still studying. */
  yearCompleted: z.nullable(YearSchema),
  /** GPA, grade or division as written. */
  result: z.nullable(ProfileTextSchema),
};
const WorkShape = {
  employer: ProfileTextSchema,
  role: ProfileTextSchema,
  from: MonthSchema,
  /** Null while working there. */
  to: z.nullable(MonthSchema),
};
const TestShape = {
  testName: ProfileTextSchema,
  takenOn: DateOnlySchema,
  score: ProfileTextSchema,
};
const TravelShape = { country: ProfileTextSchema, purpose: ProfileTextSchema, year: YearSchema };
/** Sensitive: it can hold a refusal. Sealed at rest; masked for staff until an audited reveal. */
const VisaHistoryShape = {
  country: ProfileTextSchema,
  visaType: ProfileTextSchema,
  year: YearSchema,
  outcome: z.enum(VISA_HISTORY_OUTCOMES),
  /** Only with a refusal: what the refusal said, in the student's words. */
  refusalNote: z.nullable(
    z.string().check(z.trim(), z.minLength(1), z.maxLength(REFUSAL_NOTE_MAX_LENGTH)),
  ),
};

function workDatesInOrder(work: { from: string; to: string | null }): boolean {
  // YYYY-MM sorts as text in date order.
  return work.to === null || work.from <= work.to;
}

function refusalNoteOnlyWithRefusal(entry: {
  outcome: (typeof VISA_HISTORY_OUTCOMES)[number];
  refusalNote: string | null;
}): boolean {
  return entry.outcome === 'refused' || entry.refusalNote === null;
}

const listOf = <TItem extends z.ZodMiniType>(item: TItem, max: number) =>
  z.array(item).check(z.maxLength(max));

/** The visa history the student writes. Exported for the server's sealed copy. */
export const VisaHistoryEntrySchema = z.strictObject(VisaHistoryShape).check(
  z.refine(refusalNoteOnlyWithRefusal, {
    error: 'A refusal note goes only with a refused visa',
    path: ['refusalNote'],
  }),
);

/** The student replaces every list at once. Each list may be empty. */
export const UpdatePortalProfileBodySchema = z.strictObject({
  sponsors: listOf(z.strictObject(SponsorShape), PROFILE_LIST_LIMITS.sponsors),
  education: listOf(z.strictObject(EducationShape), PROFILE_LIST_LIMITS.education),
  work: listOf(
    z
      .strictObject(WorkShape)
      .check(z.refine(workDatesInOrder, { error: 'Ends before it starts', path: ['to'] })),
    PROFILE_LIST_LIMITS.work,
  ),
  tests: listOf(z.strictObject(TestShape), PROFILE_LIST_LIMITS.tests),
  travel: listOf(z.strictObject(TravelShape), PROFILE_LIST_LIMITS.travel),
  visaHistory: listOf(VisaHistoryEntrySchema, PROFILE_LIST_LIMITS.visaHistory),
});

export const ChangePortalLanguageBodySchema = z.strictObject({
  preferredLanguage: z.enum(PREFERRED_LANGUAGES),
});

const ProfileListsOutputShape = {
  sponsors: z.array(z.object(SponsorShape)),
  education: z.array(z.object(EducationShape)),
  work: z.array(z.object(WorkShape)),
  tests: z.array(z.object(TestShape)),
  travel: z.array(z.object(TravelShape)),
};
const VisaHistoryOutputSchema = z.array(z.object(VisaHistoryShape));
const MaskedSchema = z.object({ isSet: z.boolean() });

/** The student's own profile in the portal. Date of birth and passport stay masked here. */
export const PortalProfileSchema = z.object({
  studentId: z.string(),
  contact: z.object({
    fullName: z.string(),
    phone: z.string(),
    email: z.nullable(z.string()),
    preferredLanguage: z.enum(PREFERRED_LANGUAGES),
    dateOfBirth: MaskedSchema,
    passportNumber: MaskedSchema,
  }),
  ...ProfileListsOutputShape,
  /** The student's own visa history, as they wrote it. */
  visaHistory: VisaHistoryOutputSchema,
  /** Null until the student first saves the profile. */
  updatedAt: z.nullable(z.string()),
});

export const PortalProfileChangeResultSchema = z.object({ studentId: z.string() });

/** The profile on the student record. Visa history is masked: read it through the audited reveal. */
export const StaffStudentProfileSchema = z.object({
  studentId: z.string(),
  ...ProfileListsOutputShape,
  visaHistory: z.object({ isSet: z.boolean(), count: z.number() }),
  updatedAt: z.nullable(z.string()),
});

export const RevealedVisaHistorySchema = z.object({
  studentId: z.string(),
  visaHistory: VisaHistoryOutputSchema,
});

// Documents

export const PortalChecklistItemParamsSchema = z.strictObject({ checklistItemId: ObjectIdSchema });
export const PortalDocumentParamsSchema = z.strictObject({ documentId: ObjectIdSchema });

/** The student's checklist. Only items the file needs now; no reviewer names, no files. */
export const PortalChecklistSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      /** Why it is asked for, from the country pack. */
      why: z.array(z.string()),
      status: z.enum(CHECKLIST_ITEM_STATUSES),
      /** The reviewer's reason, only while the item is returned. */
      returnReason: z.nullable(z.string()),
      /** Missing, returned, or uploaded and not yet opened by a reviewer. */
      uploadAllowed: z.boolean(),
    }),
  ),
});

/** Who issues the documents on the sponsor list, matched from the pack's `issued_by_en`. */
export const SPONSOR_LIST_ISSUERS = ['bank', 'ward_office'] as const;

/**
 * What to get from the bank and the ward office. English only until a native
 * speaker reviews Nepali. The pack's notes are written for staff, so they are
 * not sent here.
 */
export const PortalSponsorListSchema = z.object({
  language: z.literal('en'),
  groups: z.array(
    z.object({
      issuer: z.enum(SPONSOR_LIST_ISSUERS),
      items: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          /** The issuer as the pack writes it. */
          issuedBy: z.string(),
        }),
      ),
    }),
  ),
});

// Agreement

export const PORTAL_AGREEMENT_STATUSES = ['sent', 'signed'] as const;

export const PortalAgreementSchema = z.object({
  /** The latest agreement handed to the student, or null. Drafts and void ones are not shown. */
  agreement: z.nullable(
    z.object({
      id: z.string(),
      status: z.enum(PORTAL_AGREEMENT_STATUSES),
      /** Plain text: never render it as markup. */
      text: z.string(),
      version: z.number(),
      sentAt: z.nullable(z.string()),
      signedAt: z.nullable(z.string()),
      /** The name typed to accept it in the portal; null when signed on paper. */
      signedName: z.nullable(z.string()),
    }),
  ),
});

export const PortalAgreementParamsSchema = z.strictObject({ agreementId: ObjectIdSchema });

export const SignPortalAgreementBodySchema = z.strictObject({
  /** The student's full name, as they type it. Stored as typed. */
  typedName: PersonNameSchema,
  /** The tick that says they read it. */
  confirmRead: z.literal(true),
});

export const PortalAgreementSignedSchema = z.object({
  studentId: z.string(),
  agreementId: z.string(),
  signedAt: z.string(),
});

// Payments

const PortalInvoiceSchema = z.object({
  id: z.string(),
  number: z.string(),
  issuedAt: z.string(),
  lines: z.array(
    z.object({
      name: z.string(),
      amountMinor: z.number(),
      vatMinor: z.number(),
      totalMinor: z.number(),
    }),
  ),
  subtotalMinor: z.number(),
  vatMinor: z.number(),
  totalMinor: z.number(),
  receivedMinor: z.number(),
  outstandingMinor: z.number(),
  paymentStatus: z.enum(INVOICE_PAYMENT_STATUSES),
});

const PortalReceiptSchema = z.object({
  id: z.string(),
  number: z.string(),
  invoiceNumber: z.string(),
  paidOn: z.string(),
  amountMinor: z.number(),
  channel: z.enum(PAYMENT_CHANNELS),
  reference: z.string(),
  state: z.enum(RECEIPT_STATES),
});

export const PortalPaymentsSchema = z.object({
  currency: z.string(),
  invoices: z.array(PortalInvoiceSchema),
  receipts: z.array(PortalReceiptSchema),
  /** The consultancy's active fee schedule. */
  schedule: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.nullable(z.string()),
      amountMinor: z.number(),
      vatApplies: z.boolean(),
    }),
  ),
  /** How to pay, as the owner wrote it. Plain text. Null when not written yet. */
  paymentInstructions: z.nullable(z.string()),
  /** True when a list holds only the newest records. */
  truncated: z.boolean(),
});

// Applications

const PortalApplicationSchema = z.object({
  id: z.string(),
  providerName: z.string(),
  courseName: z.string(),
  intake: z.string(),
  stage: z.enum(APPLICATION_STAGES),
  /** The visa case opened from this application, if any. */
  visaStage: z.nullable(z.enum(VISA_STAGES)),
});

export const PortalApplicationsSchema = z.object({
  items: z.array(PortalApplicationSchema),
});

// Messages and complaints

export const PORTAL_MESSAGE_DIRECTIONS = ['from_student', 'from_staff'] as const;

export const PortalMessageBodySchema = z.strictObject({ body: PortalTextSchema });
export const PortalMessageListQuerySchema = PageQuerySchema;

/** A message as the student sees it: a colleague's display name, never their ID. */
export const PortalMessageSchema = z.object({
  id: z.string(),
  direction: z.enum(PORTAL_MESSAGE_DIRECTIONS),
  /** Plain text: never render it as markup. */
  body: z.string(),
  /** The colleague who wrote a message from staff. */
  authorName: z.nullable(z.string()),
  createdAt: z.string(),
  readAt: z.nullable(z.string()),
});

/** A message as staff see it on the student record. */
export const StaffPortalMessageSchema = z.object({
  id: z.string(),
  direction: z.enum(PORTAL_MESSAGE_DIRECTIONS),
  body: z.string(),
  author: z.nullable(MemberRefSchema),
  createdAt: z.string(),
  readAt: z.nullable(z.string()),
});

export const PortalMessageChangeResultSchema = z.object({
  studentId: z.string(),
  messageId: z.string(),
});

export const PortalComplaintBodySchema = z.strictObject({ summary: PortalTextSchema });
export const PortalComplaintResultSchema = z.object({ grievanceId: z.string() });

// Home

/** What the student should do next. The portal words each code. */
export const PORTAL_NEXT_STEPS = [
  'give_consent',
  'renew_consent',
  'sign_agreement',
  'upload_documents',
  'replace_returned_documents',
  'pay_invoices',
  'read_messages',
] as const;

export const PortalHomeSchema = z.object({
  stage: z.object({
    current: z.enum(STUDENT_STAGES),
    /** Position on the way from onboarding to completed, from 1. Null once withdrawn. */
    step: z.nullable(z.number()),
    of: z.number(),
  }),
  counsellorName: z.nullable(z.string()),
  nextSteps: z.array(z.object({ kind: z.enum(PORTAL_NEXT_STEPS), count: z.number() })),
  /** The newest messages from the consultancy. */
  latestMessages: z.array(PortalMessageSchema),
});

// Privacy

export const DATA_REQUEST_KINDS = ['correction', 'deletion'] as const;
export const DATA_REQUEST_STATUSES = ['open', 'done', 'declined'] as const;
export type DataRequestStatus = (typeof DATA_REQUEST_STATUSES)[number];

/**
 * A request is decided once. Deciding records the decision only: the owner
 * makes a correction on the record itself, and nothing is deleted automatically
 * (the retention service does not exist yet).
 */
export const DATA_REQUEST_TRANSITIONS: Readonly<
  Record<DataRequestStatus, readonly DataRequestStatus[]>
> = {
  open: ['done', 'declined'],
  done: [],
  declined: [],
};

/** @returns true only when the table lists the move */
export function canMoveDataRequest(from: DataRequestStatus, to: DataRequestStatus): boolean {
  return DATA_REQUEST_TRANSITIONS[from].includes(to);
}

export const CreateDataRequestBodySchema = z.strictObject({
  kind: z.enum(DATA_REQUEST_KINDS),
  details: PortalTextSchema,
});

export const DataRequestDecisionBodySchema = z.strictObject({
  status: z.enum(['done', 'declined'] as const),
  note: PortalTextSchema,
});

export const DataRequestParamsSchema = z.strictObject({ dataRequestId: ObjectIdSchema });

export const DataRequestListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  status: z.optional(z.enum(DATA_REQUEST_STATUSES)),
});

/** A request as the student sees it. */
export const PortalDataRequestSchema = z.object({
  id: z.string(),
  kind: z.enum(DATA_REQUEST_KINDS),
  details: z.string(),
  status: z.enum(DATA_REQUEST_STATUSES),
  decisionNote: z.nullable(z.string()),
  createdAt: z.string(),
  decidedAt: z.nullable(z.string()),
});

/** A decided request on the student's privacy page: what was asked, the decision and the note. */
export const PortalDecidedRequestSchema = z.object({
  id: z.string(),
  kind: z.enum(DATA_REQUEST_KINDS),
  status: z.enum(DATA_REQUEST_STATUSES),
  decisionNote: z.nullable(z.string()),
  decidedAt: z.nullable(z.string()),
});

/** A request as the owner sees it. */
export const DataRequestSchema = z.object({
  ...PortalDataRequestSchema.shape,
  studentId: z.string(),
  decidedBy: z.nullable(MemberRefSchema),
});

/** A student's WhatsApp records, by kind. */
export const WhatsAppHoldingsSchema = z.object({
  conversations: z.number(),
  messages: z.number(),
  /** Internal notes staff wrote on those conversations. */
  notes: z.number(),
  /** AI reply drafts and summaries made from those conversations. */
  suggestions: z.number(),
});

export const DataRequestChangeResultSchema = z.object({
  studentId: z.string(),
  dataRequestId: z.string(),
});

/** `POST /data-requests/:dataRequestId/decide`. */
export const DataRequestDecisionResultSchema = z.object({
  ...DataRequestChangeResultSchema.shape,
  /**
   * For a deletion request: the student's WhatsApp records, so staff know they
   * exist. Deciding deletes nothing. Null for a correction request.
   */
  whatsApp: z.nullable(WhatsAppHoldingsSchema),
});

/** One WhatsApp message in the student's data download. */
export const PortalWhatsAppMessageSchema = z.object({
  direction: z.enum(MESSAGE_DIRECTIONS),
  sentAt: z.string(),
  type: z.enum(MESSAGE_TYPES),
  /** Null for a document, image or other media; the file itself is not held. */
  text: z.nullable(z.string()),
});

/** What the consultancy holds about the student, by category, with counts. */
export const PortalPrivacySchema = z.object({
  held: z.object({
    contact: z.literal(true),
    profile: z.boolean(),
    checklistItems: z.number(),
    documents: z.number(),
    agreements: z.number(),
    invoices: z.number(),
    receipts: z.number(),
    applications: z.number(),
    messages: z.number(),
    /** WhatsApp conversations with the consultancy linked to the student. */
    whatsappConversations: z.number(),
    whatsappMessages: z.number(),
    dataRequests: z.number(),
  }),
  /** The latest consent record, withdrawn or not. */
  consent: z.nullable(ConsentSummarySchema),
  /** Requests not yet decided. */
  openRequests: z.array(PortalDataRequestSchema),
  /** Decided requests, newest first, with the consultancy's note to the student. */
  decidedRequests: z.array(PortalDecidedRequestSchema),
});

/**
 * The student's own data as JSON, for `/privacy`. Each list holds at most the
 * newest few hundred records; `truncated` says when one was cut. Date of birth
 * and passport number are shown as recorded or not, never in clear.
 */
export const PortalPrivacyExportSchema = z.object({
  studentId: z.string(),
  exportedAt: z.string(),
  organisationName: z.string(),
  contact: PortalProfileSchema.shape.contact,
  profile: z.nullable(
    z.object({
      ...ProfileListsOutputShape,
      visaHistory: VisaHistoryOutputSchema,
      updatedAt: z.string(),
    }),
  ),
  consents: z.array(ConsentSummarySchema),
  checklist: z.array(z.object({ name: z.string(), status: z.enum(CHECKLIST_ITEM_STATUSES) })),
  agreements: z.array(
    z.object({
      id: z.string(),
      status: z.enum(['draft', 'sent', 'signed', 'void'] as const),
      version: z.number(),
      sentAt: z.nullable(z.string()),
      signedAt: z.nullable(z.string()),
    }),
  ),
  invoices: z.array(PortalInvoiceSchema),
  receipts: z.array(PortalReceiptSchema),
  applications: z.array(PortalApplicationSchema),
  messages: z.array(PortalMessageSchema),
  /** Newest first. */
  whatsappMessages: z.array(PortalWhatsAppMessageSchema),
  dataRequests: z.array(PortalDataRequestSchema),
  truncated: z.boolean(),
});

export type UpdatePortalProfileBody = z.infer<typeof UpdatePortalProfileBodySchema>;
export type VisaHistoryEntry = z.infer<typeof VisaHistoryEntrySchema>;
export type PortalProfile = z.infer<typeof PortalProfileSchema>;
export type StaffStudentProfile = z.infer<typeof StaffStudentProfileSchema>;
export type PortalChecklist = z.infer<typeof PortalChecklistSchema>;
export type PortalSponsorList = z.infer<typeof PortalSponsorListSchema>;
export type SponsorListIssuer = (typeof SPONSOR_LIST_ISSUERS)[number];
export type PortalAgreement = z.infer<typeof PortalAgreementSchema>;
export type PortalPayments = z.infer<typeof PortalPaymentsSchema>;
export type PortalInvoice = z.infer<typeof PortalInvoiceSchema>;
export type PortalReceipt = z.infer<typeof PortalReceiptSchema>;
export type PortalApplications = z.infer<typeof PortalApplicationsSchema>;
export type PortalApplication = z.infer<typeof PortalApplicationSchema>;
export type PortalMessage = z.infer<typeof PortalMessageSchema>;
export type StaffPortalMessage = z.infer<typeof StaffPortalMessageSchema>;
export type PortalMessageDirection = (typeof PORTAL_MESSAGE_DIRECTIONS)[number];
export type PortalHome = z.infer<typeof PortalHomeSchema>;
export type PortalNextStep = (typeof PORTAL_NEXT_STEPS)[number];
export type PortalDataRequest = z.infer<typeof PortalDataRequestSchema>;
export type PortalDecidedRequest = z.infer<typeof PortalDecidedRequestSchema>;
export type DataRequest = z.infer<typeof DataRequestSchema>;
export type DataRequestDecision = z.infer<typeof DataRequestDecisionResultSchema>;
export type WhatsAppHoldings = z.infer<typeof WhatsAppHoldingsSchema>;
export type PortalWhatsAppMessage = z.infer<typeof PortalWhatsAppMessageSchema>;
export type DataRequestListQuery = z.infer<typeof DataRequestListQuerySchema>;
export type PortalPrivacy = z.infer<typeof PortalPrivacySchema>;
export type PortalPrivacyExport = z.infer<typeof PortalPrivacyExportSchema>;
