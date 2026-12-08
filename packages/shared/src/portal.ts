import * as z from 'zod/mini';
import { EmailSchema, PersonNameSchema } from './auth';
import { ObjectIdSchema } from './ids';
import { PREFERRED_LANGUAGES } from './records';
import { STUDENT_STAGES } from './students';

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
  inviteUrl: z.string(),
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
export type PortalMe = z.infer<typeof PortalMeSchema>;
export type ConsentNotice = z.infer<typeof ConsentNoticeSchema>;
export type PortalAccountStatus = (typeof PORTAL_ACCOUNT_STATUSES)[number];
