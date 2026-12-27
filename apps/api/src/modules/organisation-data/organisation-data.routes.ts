import {
  AdminOrganisationDataRequestListQuerySchema,
  AdminOrganisationDataRequestPageSchema,
  OrganisationDataRequestChangeResultSchema,
  OrganisationDataRequestListQuerySchema,
  OrganisationDataRequestPageSchema,
  OrganisationDataRequestParamsSchema,
  OrganisationExportLinkSchema,
  RequestOrganisationExportInputSchema,
  RequestOrganisationDeletionBodySchema,
  RETENTION_SCHEDULE,
  RETENTION_SCHEDULE_SOURCE,
  RetentionScheduleSchema,
  SecuritySettingsChangeResultSchema,
  SecuritySettingsSchema,
  UpdateSecuritySettingsBodySchema,
} from '@aos/shared';
import type { Clock, StaffSessionActor } from '../../platform/auth/session';
import { adminRoute } from '../../platform/http/admin-route';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import type { DocumentStorage } from '../../platform/storage/storage';
import { listAdminOrganisationDataRequests } from './admin-data-requests.service';
import {
  createOrganisationExportLink,
  listOrganisationDataRequests,
  requestOrganisationDeletion,
  requestOrganisationExport,
  withdrawOrganisationDeletion,
} from './organisation-data.service';
import { readSecuritySettings, updateSecuritySettings } from './security-settings.service';

/** Where the bulk export alert goes. Any logger with `warn` (IDs only are passed). */
export interface BulkExportAlertSink {
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface OrganisationDataDependencies {
  clock: Clock;
  storage: DocumentStorage;
  /**
   * docs/08-security-soc2.md asks for an alert on bulk exports. There is no
   * alert channel yet, so the alert is a warn line with IDs only, for log
   * monitoring to pick up (plan, area 11).
   */
  alerts: BulkExportAlertSink;
}

export const BULK_EXPORT_ALERT = 'bulk_export';
const BASE = '/organisation-data-requests';
const WITHOUT_SEALED_VALUES = { includeSealedValues: false };
const requestResource = (result: { requestId: string }) => ({
  type: 'organisation_data_request',
  id: result.requestId,
});
const organisationResource = (result: { organisationId: string }) => ({
  type: 'organisation',
  id: result.organisationId,
});

/** Raises the bulk export alert after the audited change commits. */
function raiseBulkExportAlert(
  alerts: BulkExportAlertSink,
  event: 'organisation.export_request' | 'organisation.export_download',
  actor: StaffSessionActor,
  request: { requestId: string; sensitive: boolean },
): void {
  alerts.warn(
    {
      alert: BULK_EXPORT_ALERT,
      event,
      // True when the export holds sealed values in clear (founder, 10 December 2026).
      sensitive: request.sensitive,
      orgId: actor.orgId,
      userId: actor.userId,
      organisationDataRequestId: request.requestId,
    },
    'bulk export',
  );
}

function securityRoutes(): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/settings/security',
      action: 'security_settings.read',
      output: SecuritySettingsSchema,
      handler: ({ db }) => readSecuritySettings(db),
    }),
    tenantRoute({
      method: 'PUT',
      url: '/settings/security',
      action: 'security_settings.update',
      // Shortening the idle timeout or limiting invite domains only protects the
      // organisation, so a suspended one may still do it (founder's default, 10 December 2026).
      allowedWhileSuspended: true,
      input: { body: UpdateSecuritySettingsBodySchema },
      output: SecuritySettingsChangeResultSchema,
      audit: { action: 'security_settings.update', resource: organisationResource },
      handler: ({ db, actor, body }) => updateSecuritySettings(db, actor, body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/retention-schedule',
      action: 'retention.read',
      output: RetentionScheduleSchema,
      handler: () =>
        Promise.resolve({
          source: RETENTION_SCHEDULE_SOURCE,
          enforced: false,
          editable: false,
          rows: [...RETENTION_SCHEDULE],
        }),
    }),
  ];
}

/**
 * `/settings/security` and `/settings/data`: security settings, the retention
 * schedule, and the organisation's own export and deletion requests. The
 * export, its download and deletion requests stay open while the organisation
 * is suspended (docs/12-platform-admin.md, "Suspension"). None is open to a
 * support session: they are changes, and support only reads.
 *
 * @param dependencies - Clock, storage for export links, and the alert sink
 * @returns The routes, for routes.ts
 */
export function organisationDataRoutes(
  dependencies: OrganisationDataDependencies,
): RegisteredRoute[] {
  const { clock, storage, alerts } = dependencies;
  return [
    ...securityRoutes(),
    tenantRoute({
      method: 'GET',
      url: BASE,
      action: 'organisation_data_request.read',
      input: { query: OrganisationDataRequestListQuerySchema },
      output: OrganisationDataRequestPageSchema,
      handler: ({ db, query }) => listOrganisationDataRequests(db, query, clock()),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/export`,
      action: 'organisation.export',
      allowedWhileSuspended: true,
      input: { body: RequestOrganisationExportInputSchema },
      output: OrganisationDataRequestChangeResultSchema,
      audit: { action: 'organisation.export_request', resource: requestResource },
      onCommitted: ({ actor, body, result }) =>
        raiseBulkExportAlert(alerts, 'organisation.export_request', actor, {
          requestId: (result as { requestId: string }).requestId,
          sensitive: (body ?? WITHOUT_SEALED_VALUES).includeSealedValues,
        }),
      handler: async ({ db, directory, actor, body: given, requestId }) => {
        const body = given ?? WITHOUT_SEALED_VALUES;
        return requestOrganisationExport(db, directory, actor, body, {
          now: clock(),
          httpRequestId: requestId,
        });
      },
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/:requestId/download`,
      action: 'organisation.export',
      allowedWhileSuspended: true,
      input: { params: OrganisationDataRequestParamsSchema },
      output: OrganisationExportLinkSchema,
      audit: { action: 'organisation.export_download', resource: requestResource },
      onCommitted: ({ actor, result }) => {
        const link = result as { requestId: string; sensitive: boolean };
        raiseBulkExportAlert(alerts, 'organisation.export_download', actor, {
          requestId: link.requestId,
          sensitive: link.sensitive,
        });
      },
      handler: async ({ db, actor, params }) => {
        return createOrganisationExportLink(db, storage, actor, {
          requestId: params.requestId,
          now: clock(),
        });
      },
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/deletion`,
      action: 'organisation.deletion_request',
      allowedWhileSuspended: true,
      input: { body: RequestOrganisationDeletionBodySchema },
      output: OrganisationDataRequestChangeResultSchema,
      audit: { action: 'organisation.deletion_request', resource: requestResource },
      handler: ({ db, directory, actor, body }) =>
        requestOrganisationDeletion(db, directory, actor, body, { now: clock() }),
    }),
    tenantRoute({
      method: 'POST',
      url: `${BASE}/:requestId/withdraw`,
      action: 'organisation.deletion_request',
      allowedWhileSuspended: true,
      input: { params: OrganisationDataRequestParamsSchema },
      output: OrganisationDataRequestChangeResultSchema,
      audit: { action: 'organisation.deletion_withdraw', resource: requestResource },
      handler: ({ db, actor, params }) =>
        withdrawOrganisationDeletion(db, actor, { requestId: params.requestId, now: clock() }),
    }),
  ];
}

/**
 * The admin portal's data requests page: organisations' export and deletion
 * requests with status and due dates. Read only in Release 1.
 *
 * @param dependencies - The clock, for overdue
 * @returns The routes, for routes.ts
 */
export function adminOrganisationDataRequestRoutes(dependencies: {
  clock: Clock;
}): RegisteredRoute[] {
  return [
    adminRoute({
      method: 'GET',
      url: '/admin/organisation-data-requests',
      action: 'organisation_data_request.read',
      input: { query: AdminOrganisationDataRequestListQuerySchema },
      output: AdminOrganisationDataRequestPageSchema,
      handler: ({ db, query }) =>
        listAdminOrganisationDataRequests(db, query, dependencies.clock()),
    }),
  ];
}
