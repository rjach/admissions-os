import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { ORGANISATION_STATUSES } from './organisation';
import { ROLES } from './permissions';

/** Password policy for staff. Length is what matters; no composition rules (NIST SP 800-63B). */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
const NAME_MAX_LENGTH = 200;
const INVITE_TOKEN_MAX_LENGTH = 200;
const TOTP_CODE_PATTERN = /^\d{6}$/;

/** An email, trimmed and lower-cased so one person has one account. */
export const EmailSchema = z.pipe(z.string().check(z.trim(), z.toLowerCase()), z.email());

/** A new password. Checked against the breach list on the server as well. */
export const NewPasswordSchema = z
  .string()
  .check(z.minLength(PASSWORD_MIN_LENGTH), z.maxLength(PASSWORD_MAX_LENGTH));

export const PersonNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(NAME_MAX_LENGTH));

export const SignInBodySchema = z.strictObject({
  email: EmailSchema,
  // Any length is accepted at sign-in up to the maximum, so an old password still works.
  password: z.string().check(z.minLength(1), z.maxLength(PASSWORD_MAX_LENGTH)),
});

export const SignInResultSchema = z.object({
  next: z.enum(['two_factor', 'enrol_two_factor']),
});

export const TwoFactorCodeBodySchema = z.strictObject({
  code: z.string().check(z.regex(TOTP_CODE_PATTERN, 'Expected six digits')),
});

/** Shown once, while the person sets up their authenticator app. */
export const TwoFactorEnrolmentSchema = z.object({
  secret: z.string(),
  otpauthUri: z.string(),
});

export const SignedInResultSchema = z.object({ next: z.literal('app') });

const OrganisationSummarySchema = z.object({ id: z.string(), name: z.string() });

export const SessionSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  organisation: OrganisationSummarySchema,
  /** `suspended`: reads and exports work, other changes answer `organisation_suspended`. */
  organisationStatus: z.enum(ORGANISATION_STATUSES),
  role: z.enum(ROLES),
  /** Every organisation the person can switch to, including the current one. */
  organisations: z.array(OrganisationSummarySchema),
  /**
   * Present only in a support session: Admissions OS support reading this
   * organisation's records with the owner's approval, until `accessEndsAt`.
   * Members never get it.
   */
  support: z.optional(z.object({ accessEndsAt: z.string() })),
  /**
   * Present only for a member who decides support requests (the owner): how
   * many wait for their decision in this organisation. Counted only for them,
   * so other roles' session reads ask the database nothing more. Never in a
   * support session.
   */
  waitingSupportRequests: z.optional(z.number()),
});

export const SwitchOrganisationBodySchema = z.strictObject({ organisationId: ObjectIdSchema });

export const SwitchOrganisationResultSchema = z.object({ organisation: OrganisationSummarySchema });

export const AcceptInviteBodySchema = z.strictObject({
  token: z.string().check(z.minLength(1), z.maxLength(INVITE_TOKEN_MAX_LENGTH)),
  name: PersonNameSchema,
  password: NewPasswordSchema,
});

export const SignInNextResultSchema = z.object({ next: z.literal('sign_in') });

/**
 * After a new person accepts an invite they set up two-factor in the session
 * the acceptance started. A person who already has an account
 * is told to sign in and accept from inside that session instead; this route
 * never takes or checks their existing password.
 */
export const AcceptInviteResultSchema = z.object({
  next: z.enum(['enrol_two_factor', 'sign_in_to_accept']),
});

/** Accepting an invite while signed in. The person proved who they are by signing in. */
export const AcceptInviteAsCurrentUserBodySchema = z.strictObject({
  token: z.string().check(z.minLength(1), z.maxLength(INVITE_TOKEN_MAX_LENGTH)),
});

export const JoinedOrganisationResultSchema = z.object({
  organisation: OrganisationSummarySchema,
});

export type SignInBody = z.infer<typeof SignInBodySchema>;
export type SignInResult = z.infer<typeof SignInResultSchema>;
export type TwoFactorEnrolment = z.infer<typeof TwoFactorEnrolmentSchema>;
export type Session = z.infer<typeof SessionSchema>;
export type AcceptInviteBody = z.infer<typeof AcceptInviteBodySchema>;
export type AcceptInviteResult = z.infer<typeof AcceptInviteResultSchema>;
