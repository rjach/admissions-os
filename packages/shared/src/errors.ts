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
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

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
