import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { MemberRefSchema } from './records';

/**
 * Support sessions (docs/12-platform-admin.md, "Support sessions"). Admissions
 * OS support asks an organisation for read-only access with a reason and a
 * length; the organisation's owner approves or denies; once approved, the
 * person who asked opens a session in the staff app with a one-time code.
 * Every request a support session makes is written to the organisation's
 * audit log. The organisation never sees which of our staff asked.
 */

export const SUPPORT_REASON_MIN_LENGTH = 10;
export const SUPPORT_REASON_MAX_LENGTH = 500;
export const SUPPORT_MIN_DURATION_MINUTES = 15;
/** Four hours: the most the founder allows (9 December 2026). */
export const SUPPORT_MAX_DURATION_MINUTES = 240;

/** What is stored. Whether approved access has run out is worked out from `accessEndsAt`. */
export const SUPPORT_ACCESS_STATUSES = ['requested', 'approved', 'denied', 'ended'] as const;

/**
 * What people see. `active`: approved and not yet run out. `expired`: approved
 * and past `accessEndsAt`.
 */
export const SUPPORT_ACCESS_STATES = ['requested', 'active', 'expired', 'denied', 'ended'] as const;

/** Who ended access early: the organisation (a member) or Admissions OS support. */
export const SUPPORT_ACCESS_ENDED_BY = ['member', 'support'] as const;

export type SupportAccessStatus = (typeof SUPPORT_ACCESS_STATUSES)[number];
export type SupportAccessState = (typeof SUPPORT_ACCESS_STATES)[number];

/**
 * The state a request is in at a moment.
 *
 * @param request - Its stored status and, once approved, when access ends
 * @param now - The current time
 * @returns `active` or `expired` for an approved request; otherwise its status
 */
export function supportAccessState(
  request: { status: SupportAccessStatus; accessEndsAt: Date | null },
  now: Date,
): SupportAccessState {
  if (request.status !== 'approved') return request.status;
  const endsAt = request.accessEndsAt?.getTime() ?? 0;
  return endsAt > now.getTime() ? 'active' : 'expired';
}

/** Shown to the organisation's owner, so it is written for them. */
export const SupportReasonSchema = z
  .string()
  .check(z.trim(), z.minLength(SUPPORT_REASON_MIN_LENGTH), z.maxLength(SUPPORT_REASON_MAX_LENGTH));

export const SupportDurationSchema = z
  .int()
  .check(z.gte(SUPPORT_MIN_DURATION_MINUTES), z.lte(SUPPORT_MAX_DURATION_MINUTES));

// ---------- The handoff code ----------

/**
 * Letters and digits that cannot be mistaken for each other when read aloud
 * or typed: no 0, 1, I, L or O.
 */
export const SUPPORT_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Three groups of four, shown as `ABCD-EFGH-JKMN`. */
export const SUPPORT_CODE_GROUP_LENGTH = 4;
export const SUPPORT_CODE_GROUPS = 3;
const SUPPORT_CODE_PATTERN = /^[A-HJKMNP-Z2-9]{4}-?[A-HJKMNP-Z2-9]{4}-?[A-HJKMNP-Z2-9]{4}$/;

/** The code as typed into the staff app. Upper case, with or without the hyphens. */
export const SupportCodeSchema = z
  .string()
  .check(
    z.trim(),
    z.toUpperCase(),
    z.regex(SUPPORT_CODE_PATTERN, 'Expected a code such as ABCD-EFGH-JKMN'),
  );

// ---------- Admin portal ----------

export const RequestSupportAccessBodySchema = z.strictObject({
  reason: SupportReasonSchema,
  durationMinutes: SupportDurationSchema,
});

/** Opening and ending also need a reason: every admin change has one. */
export const SupportActionBodySchema = z.strictObject({ reason: SupportReasonSchema });

export const AdminSupportRequestParamsSchema = z.strictObject({
  organisationId: ObjectIdSchema,
  requestId: ObjectIdSchema,
});

export const AdminSupportRequestListQuerySchema = PageQuerySchema;

/** A request as our staff see it. No member of the organisation is named. */
export const AdminSupportRequestSchema = z.object({
  id: z.string(),
  organisationId: z.string(),
  reason: z.string(),
  durationMinutes: z.number(),
  requestedByStaffId: z.string(),
  requestedAt: z.string(),
  state: z.enum(SUPPORT_ACCESS_STATES),
  decidedAt: z.nullable(z.string()),
  accessEndsAt: z.nullable(z.string()),
  endedAt: z.nullable(z.string()),
  endedBy: z.nullable(z.enum(SUPPORT_ACCESS_ENDED_BY)),
});

export const AdminSupportRequestPageSchema = z.object({
  items: z.array(AdminSupportRequestSchema),
  nextCursor: z.nullable(z.string()),
});

export const SupportRequestChangeResultSchema = z.object({
  organisationId: z.string(),
  requestId: z.string(),
});

/**
 * How long a one-time support code works after the admin portal shows it.
 * The API sets the expiry from this; the admin portal's countdown and the
 * staff app's sign-in page say it from this. Change it here only.
 */
export const SUPPORT_HANDOFF_CODE_SECONDS = 120;

/** The staff app page where support types the code (`apps/web/src/routes/support/sign-in.tsx`). */
export const SUPPORT_SIGN_IN_PATH = '/support/sign-in';

/**
 * Shown once, to the person who asked for access, to type into the staff app.
 * It works once, for SUPPORT_HANDOFF_CODE_SECONDS. Never stored in clear, sent or logged.
 */
export const SupportHandoffCodeSchema = z.object({
  organisationId: z.string(),
  requestId: z.string(),
  code: z.string(),
  expiresAt: z.string(),
  /**
   * Where to type the code: the staff app's origin from the API's
   * configuration plus SUPPORT_SIGN_IN_PATH. Never built from the request.
   */
  signInUrl: z.string(),
});

// ---------- Staff app ----------

export const StartSupportSessionBodySchema = z.strictObject({ code: SupportCodeSchema });

export const SupportSessionStartedSchema = z.object({
  next: z.literal('app'),
  accessEndsAt: z.string(),
});

export const SupportRequestParamsSchema = z.strictObject({ requestId: ObjectIdSchema });

export const SupportRequestListQuerySchema = PageQuerySchema;

/** A request as the organisation's owner sees it: "Admissions OS support", never a name. */
export const SupportRequestSchema = z.object({
  id: z.string(),
  reason: z.string(),
  durationMinutes: z.number(),
  requestedAt: z.string(),
  state: z.enum(SUPPORT_ACCESS_STATES),
  decidedBy: z.nullable(MemberRefSchema),
  decidedAt: z.nullable(z.string()),
  accessEndsAt: z.nullable(z.string()),
  endedAt: z.nullable(z.string()),
  endedBy: z.nullable(z.enum(SUPPORT_ACCESS_ENDED_BY)),
});

export const SupportRequestPageSchema = z.object({
  items: z.array(SupportRequestSchema),
  nextCursor: z.nullable(z.string()),
});

export const SupportDecisionResultSchema = z.object({ requestId: z.string() });

export type RequestSupportAccessBody = z.infer<typeof RequestSupportAccessBodySchema>;
export type AdminSupportRequest = z.infer<typeof AdminSupportRequestSchema>;
export type SupportHandoffCode = z.infer<typeof SupportHandoffCodeSchema>;
export type SupportRequest = z.infer<typeof SupportRequestSchema>;
