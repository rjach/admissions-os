import * as z from 'zod/mini';

/**
 * Every error the API can return. The web app switches on these codes;
 * it never parses message text.
 */
export const ERROR_CODES = [
  'unauthenticated',
  'forbidden',
  'not_found',
  'invalid_input',
  'conflict',
  'rate_limited',
  'storage_not_configured',
  // The model is off, unreachable, too slow or over budget. The caller does the step by hand.
  'ai_unavailable',
  // The model answered, but the answer failed validation or the wording filter and was discarded.
  'ai_output_rejected',
  // A service the step needs is not set up yet, for example delivery of portal sign-in codes.
  'unavailable',
  // WhatsApp inbox (area 9). Free text needs the 24-hour window, opened by the contact's last message.
  'whatsapp_window_closed',
  // A template outside the 24-hour window needs an opt-in recorded by staff.
  'whatsapp_opt_in_missing',
  // The upload link and AI suggestions need the conversation linked to a student.
  'whatsapp_not_linked_to_student',
  // The upload link needs the student to have a portal account: invite them from the Portal tab.
  'portal_account_missing',
  // AI suggestions need the student's current consent to AI reading and sending data abroad.
  'ai_consent_missing',
  // The organisation is suspended by Admissions OS: reads, exports and the routes marked as
  // allowed while suspended still work; every other change is refused.
  'organisation_suspended',
  // A support session (Admissions OS support, with the owner's approval) can only read.
  'support_read_only',
  // The organisation allows invites only to the email domains its owner listed.
  'email_domain_not_allowed',
  // Our VAT invoices and credit notes are off on this server until the accountant's sign-off is
  // recorded in configuration (PLATFORM_INVOICING_APPROVED; founder, 10 December 2026).
  'platform_invoicing_not_approved',
  // A support code was typed in a browser where a member is signed in. Support signs out of
  // their own account first; the member's session is never replaced (founder's default,
  // 10 December 2026).
  'member_session_active',
  // The browser's cookie belongs to a support session that has ended. Sent only to the
  // browser holding that cookie, so the staff app can return to the support sign-in.
  'support_session_ended',
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** The safe message sent with `organisation_suspended`, by the staff app and the portal alike. */
export const ORGANISATION_SUSPENDED_MESSAGE =
  "Your organisation's account is suspended. Reading, exporting, paying, receipts and refunds still work. New students, uploads and messages are paused.";

/** The safe message sent with `support_read_only`. */
export const SUPPORT_READ_ONLY_MESSAGE =
  'Support access is read only. Ask the organisation to make this change.';

/** The safe message sent with `email_domain_not_allowed`. */
export const EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE =
  "This email address is not on your organisation's list of allowed domains. Use an address on an allowed domain, or change the list in security settings.";

/** The safe message sent with `member_session_active`. */
export const MEMBER_SESSION_ACTIVE_MESSAGE =
  'Sign out of your own account first. A support session cannot start in a browser where you are signed in.';

/** The safe message sent with `support_session_ended`. */
export const SUPPORT_SESSION_ENDED_MESSAGE =
  'Your support session has ended. Enter a new code to read again.';

/** One rejected input field. Carries the path and the reason, never the value. */
export const FieldIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export type FieldIssue = z.infer<typeof FieldIssueSchema>;

export const ApiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    requestId: z.string(),
    issues: z.optional(z.array(FieldIssueSchema)),
  }),
});

export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
