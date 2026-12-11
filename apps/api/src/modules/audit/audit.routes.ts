import {
  AuditEventQuerySchema,
  AuditEventSchema,
  AuditExportBodySchema,
  CsvExportSchema,
  pageOf,
} from '@aos/shared';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { exportAuditEvents, listAuditEvents } from './audit.service';

/** @returns The audit log routes, for routes.ts */
export function auditRoutes(): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/audit-events',
      action: 'audit.read',
      input: { query: AuditEventQuerySchema },
      output: pageOf(AuditEventSchema),
      handler: ({ db, query }) => listAuditEvents(db, query),
    }),
    tenantRoute({
      // POST: the export is itself audited, in the same transaction as it is read.
      method: 'POST',
      url: '/audit-events/export',
      action: 'audit.export',
      // Open while suspended: a read sent as a POST.
      allowedWhileSuspended: true,
      input: { body: AuditExportBodySchema },
      output: CsvExportSchema,
      audit: {
        action: 'audit.export',
        resource: (output: Record<string, unknown>) => ({
          type: 'organisation',
          id: String(output.organisationId),
        }),
      },
      handler: async ({ db, body, actor }) => ({
        ...(await exportAuditEvents(db, body)),
        // For the audit event only; the output schema drops it.
        organisationId: actor.orgId,
      }),
    }),
  ];
}
