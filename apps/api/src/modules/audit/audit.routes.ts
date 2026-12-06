import {
  AuditEventSchema,
  ObjectIdSchema,
  PageQuerySchema,
  pageOf,
  type PageQuery,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';

/**
 * One page of the organisation's own audit log, newest first. Events written
 * from the admin portal show as Admissions OS support, with no person named.
 *
 * @param db - The tenant client
 * @param page - Cursor and limit
 * @throws AppError invalid_input for a cursor that is not an event ID
 */
async function listAuditEvents(db: TenantTransaction, page: PageQuery) {
  if (page.cursor !== undefined && !ObjectIdSchema.safeParse(page.cursor).success) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
  const rows = await db.auditEvent.findMany({
    where: page.cursor ? { id: { lt: page.cursor } } : {},
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: {
      id: true,
      action: true,
      resourceType: true,
      resourceId: true,
      actorUserId: true,
      actorKind: true,
      occurredAt: true,
    },
  });
  const pageRows = rows.slice(0, page.limit);
  return {
    items: pageRows.map((row) => {
      const bySupport = row.actorKind === 'platform_support';
      return {
        id: row.id,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        actorKind: bySupport ? ('platform_support' as const) : ('member' as const),
        actorUserId: bySupport ? null : row.actorUserId,
        occurredAt: row.occurredAt.toISOString(),
      };
    }),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/** @returns The audit log route, for routes.ts */
export function auditRoutes(): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/audit-events',
      action: 'audit.read',
      input: { query: PageQuerySchema },
      output: pageOf(AuditEventSchema),
      handler: ({ db, query }) => listAuditEvents(db, query),
    }),
  ];
}
