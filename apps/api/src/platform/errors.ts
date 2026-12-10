import type { ErrorCode, FieldIssue } from '@aos/shared';

const HTTP_STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  invalid_input: 400,
  conflict: 409,
  rate_limited: 429,
  storage_not_configured: 503,
  ai_unavailable: 503,
  ai_output_rejected: 502,
  unavailable: 503,
  whatsapp_window_closed: 409,
  whatsapp_opt_in_missing: 409,
  whatsapp_not_linked_to_student: 409,
  portal_account_missing: 409,
  ai_consent_missing: 409,
  organisation_suspended: 403,
  support_read_only: 403,
  email_domain_not_allowed: 409,
  platform_invoicing_not_approved: 503,
  member_session_active: 409,
  support_session_ended: 401,
  internal: 500,
};

/**
 * An expected failure with a code the client can act on.
 *
 * `message` is sent to the client, so it must be safe to show and must never
 * contain personal data. Put IDs for debugging in `logContext`, which is
 * logged and not sent.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly issues: FieldIssue[] | undefined;
  readonly logContext: Record<string, string> | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    details: { issues?: FieldIssue[]; logContext?: Record<string, string> } = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    this.issues = details.issues;
    this.logContext = details.logContext;
  }
}

/**
 * A record in another organisation is reported exactly like a record that does
 * not exist, so a caller cannot learn which IDs are real.
 */
export function notFound(resourceType: string, logContext?: Record<string, string>): AppError {
  return new AppError('not_found', `${resourceType} not found`, logContext ? { logContext } : {});
}
