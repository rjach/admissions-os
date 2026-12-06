import { AdminAuditPageSchema, AdminAuditQuerySchema, type AdminAuditQuery } from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import { ADMIN_AUDIT_FIELDS } from '../admin-tenants';

/**
 * One page of the admin audit log, newest first. Read-only: no route changes
 * or removes an event, and the admin client could not if one tried.
 *
 * @param db - The admin client
 * @param query - Staff and action filters, cursor and limit
 */
async function listAdminAudit(db: AdminTransaction, query: AdminAuditQuery) {
  const rows = await db.platformAuditEvent.findMany({
    where: {
      ...(query.staffId ? { staffId: query.staffId } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: ADMIN_AUDIT_FIELDS,
  });
  const page = rows.slice(0, query.limit);
  return {
    items: page.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/** @returns The admin audit route, for routes.ts */
export function adminAuditRoutes(): RegisteredRoute[] {
  return [
    adminRoute({
      method: 'GET',
      url: '/admin/audit',
      action: 'admin_audit.read',
      input: { query: AdminAuditQuerySchema },
      output: AdminAuditPageSchema,
      handler: ({ db, query }) => listAdminAudit(db, query),
    }),
  ];
}
