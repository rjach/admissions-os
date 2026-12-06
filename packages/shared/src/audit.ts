import * as z from 'zod/mini';

/**
 * The organisation's own audit log, as its owner reads it. An event written
 * from the admin portal names no person: it says "Admissions OS support".
 */
export const AUDIT_ACTOR_KINDS = ['member', 'platform_support'] as const;

export const AuditEventSchema = z.object({
  id: z.string(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string(),
  actorKind: z.enum(AUDIT_ACTOR_KINDS),
  /** The member who acted. Null when Admissions OS support acted. */
  actorUserId: z.nullable(z.string()),
  occurredAt: z.string(),
});

export type AuditEvent = z.infer<typeof AuditEventSchema>;
