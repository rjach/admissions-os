import * as z from 'zod/mini';

/**
 * The organisation's own audit log, as its owner reads it. An event written
 * from the admin portal names no person: it says "Admissions OS support". An
 * event written by a background job (the upload check, an AI reading) says
 * "Admissions OS (automatic)", with the person whose action queued it.
 */
export const AUDIT_ACTOR_KINDS = ['member', 'platform_support', 'system'] as const;

export const AuditEventSchema = z.object({
  id: z.string(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string(),
  actorKind: z.enum(AUDIT_ACTOR_KINDS),
  /** The member who acted. Null when Admissions OS support or the system acted. */
  actorUserId: z.nullable(z.string()),
  /** For `system` events: the user whose action queued the work, or null. Absent from older responses. */
  onBehalfOfUserId: z.optional(z.nullable(z.string())),
  occurredAt: z.string(),
});

export type AuditEvent = z.infer<typeof AuditEventSchema>;
