import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { DateOnlySchema, MemberRefSchema } from './records';

/**
 * The organisation's own audit log, as its owner reads it. An event written
 * from the admin portal names no person: it says "Admissions OS support". An
 * event written by a background job (the upload check, an AI reading) says
 * "Admissions OS (automatic)", with the person whose action queued it. An event
 * written from the student portal says "The student"; `actorUserId` is then the
 * portal account, never a member.
 */
export const AUDIT_ACTOR_KINDS = ['member', 'platform_support', 'system', 'student'] as const;

export const AuditEventSchema = z.object({
  id: z.string(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string(),
  actorKind: z.enum(AUDIT_ACTOR_KINDS),
  /** The member who acted. Null when Admissions OS support, the system or the student acted. */
  actorUserId: z.nullable(z.string()),
  /** For `system` events: the user whose action queued the work, or null. Absent from older responses. */
  onBehalfOfUserId: z.optional(z.nullable(z.string())),
  occurredAt: z.string(),
  /** The member who acted, by name. Null for support and the system. Absent from older responses. */
  actor: z.optional(z.nullable(MemberRefSchema)),
  /** For `system` events: the member whose action queued the work, by name. */
  onBehalfOf: z.optional(z.nullable(MemberRefSchema)),
});

export type AuditEvent = z.infer<typeof AuditEventSchema>;

/**
 * The event the admin portal copies into an organisation's own audit log when it
 * suspends the organisation. The WhatsApp send job reads it to hold a send queued
 * before a suspension.
 */
export const TENANT_SUSPEND_AUDIT_ACTION = 'tenant.suspend';

const ACTION_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*$/;
const RESOURCE_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/;
const FILTER_MAX_LENGTH = 80;

/**
 * Filters of the audit viewer (`/compliance/audit`). Dates are UTC days, both
 * included. `memberId` is a colleague picked by name. Values are IDs and codes,
 * never personal data, so they may travel in a query string.
 */
export const AuditFilterShape = {
  from: z.optional(DateOnlySchema),
  to: z.optional(DateOnlySchema),
  memberId: z.optional(ObjectIdSchema),
  action: z.optional(
    z
      .string()
      .check(
        z.maxLength(FILTER_MAX_LENGTH),
        z.regex(ACTION_PATTERN, 'Expected an action such as student.create'),
      ),
  ),
  resourceType: z.optional(
    z
      .string()
      .check(
        z.maxLength(FILTER_MAX_LENGTH),
        z.regex(RESOURCE_TYPE_PATTERN, 'Expected a record type such as student'),
      ),
  ),
};

function rangeIsOrdered(filter: { from?: string | undefined; to?: string | undefined }): boolean {
  return filter.from === undefined || filter.to === undefined || filter.from <= filter.to;
}

export const AuditEventQuerySchema = z
  .strictObject({ ...PageQuerySchema.shape, ...AuditFilterShape })
  .check(z.refine(rangeIsOrdered, 'The start date must not be after the end date'));

export const AuditExportBodySchema = z
  .strictObject(AuditFilterShape)
  .check(z.refine(rangeIsOrdered, 'The start date must not be after the end date'));

export type AuditEventQuery = z.infer<typeof AuditEventQuerySchema>;
export type AuditFilter = z.infer<typeof AuditExportBodySchema>;
