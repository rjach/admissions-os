import {
  CreateTenantBodySchema,
  CreateTenantResultSchema,
  OrganisationParamsSchema,
  OrganisationStatusChangeResultSchema,
  ReasonOnlyBodySchema,
  TenantDetailSchema,
  TenantListQuerySchema,
  TenantPageSchema,
  TENANT_SUSPEND_AUDIT_ACTION,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { staffInviteEmail, type EmailSender } from '../../platform/email/resend-email';
import { enqueuePlatformEmail } from '../../platform/email/email-outbox';
import type { FieldKey } from '../../platform/field-encryption';
import { AppError } from '../../platform/errors';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import type {
  ProvisionNewTenant,
  ReissueOwnerInvite,
} from '../../platform/provisioning/new-tenant';
import {
  createTenant,
  describeTenant,
  listTenants,
  restoreTenant,
  suspendTenant,
} from './admin-tenants.service';

export interface AdminTenantDependencies {
  clock: Clock;
  /** Create tenant writes the first branch and owner invite through this, never through a tenant client. */
  provisionNewTenant: ProvisionNewTenant;
  reissueOwnerInvite: ReissueOwnerInvite;
  emailSender?: EmailSender;
  fieldKey?: FieldKey;
  requireEmail?: boolean;
}

interface StatusChange {
  organisationId: string;
}

const organisationTarget = (result: StatusChange) => ({
  type: 'organisation',
  id: result.organisationId,
});

// The tenant sees a suspension and a restore in its own audit log, as Admissions OS support.
const organisationCopy = (result: StatusChange) => ({
  orgId: result.organisationId,
  resourceType: 'organisation',
  resourceId: result.organisationId,
});

/**
 * The tenants list, tenant detail, create tenant, and suspend and restore.
 *
 * @param dependencies - Clock, and the platform function that sets up the tenant side of create
 * @returns The routes, for routes.ts
 */
export function adminTenantRoutes(dependencies: AdminTenantDependencies): RegisteredRoute[] {
  const { clock, provisionNewTenant, reissueOwnerInvite, emailSender, requireEmail, fieldKey } =
    dependencies;

  const listRoute = adminRoute({
    method: 'GET',
    url: '/admin/tenants',
    action: 'tenant.read',
    input: { query: TenantListQuerySchema },
    output: TenantPageSchema,
    handler: ({ db, query }) => listTenants(db, query, clock()),
  });

  const detailRoute = adminRoute({
    method: 'GET',
    url: '/admin/tenants/:organisationId',
    action: 'tenant.read',
    input: { params: OrganisationParamsSchema },
    output: TenantDetailSchema,
    handler: ({ db, params }) => describeTenant(db, params.organisationId),
  });

  const createRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants',
    action: 'tenant.create',
    input: { body: CreateTenantBodySchema },
    output: CreateTenantResultSchema,
    audit: {
      action: 'tenant.create',
      target: (result) => ({ type: 'organisation', id: result.organisationId }),
      tenantCopy: (result) => ({
        orgId: result.organisationId,
        resourceType: 'organisation',
        resourceId: result.organisationId,
      }),
    },
    onInTransaction: emailSender
      ? async ({ db, body, result }) => {
          const created = result as {
            inviteUrl?: string;
            emailStatus?: 'queued' | 'accepted' | 'rejected' | 'unknown';
          };
          const url = created.inviteUrl;
          if (url) {
            if (!fieldKey) throw new Error('Email outbox encryption is not configured.');
            await enqueuePlatformEmail(db, fieldKey, staffInviteEmail(body.ownerEmail, url));
            created.inviteUrl = undefined;
            created.emailStatus = 'queued';
          }
        }
      : undefined,
    handler: ({ db, body, actor, requestId }) => {
      if (requireEmail && !emailSender) {
        throw new AppError('unavailable', 'Invitation email is not configured');
      }
      return createTenant(db, body, {
        provisionNewTenant,
        staffId: actor.staffId,
        requestId,
        now: clock(),
      });
    },
  });

  const reissueOwnerRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants/:organisationId/reissue-owner-invite',
    action: 'tenant.create',
    input: { params: OrganisationParamsSchema, body: ReasonOnlyBodySchema },
    output: CreateTenantResultSchema,
    audit: { action: 'tenant.owner_invite_reissue', target: organisationTarget },
    onInTransaction: emailSender
      ? async ({ result }) => {
          const invite = result as { inviteUrl?: string; emailStatus?: string };
          invite.inviteUrl = undefined;
          invite.emailStatus = 'queued';
          return Promise.resolve();
        }
      : undefined,
    handler: ({ params, requestId }) => {
      if (requireEmail && !emailSender) {
        throw new AppError('unavailable', 'Invitation email is not configured');
      }
      return reissueOwnerInvite(params.organisationId, { requestId, now: clock() });
    },
  });

  const suspendRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants/:organisationId/suspend',
    action: 'tenant.suspend',
    input: { params: OrganisationParamsSchema, body: ReasonOnlyBodySchema },
    output: OrganisationStatusChangeResultSchema,
    audit: {
      action: TENANT_SUSPEND_AUDIT_ACTION,
      target: organisationTarget,
      tenantCopy: organisationCopy,
    },
    handler: ({ db, params }) => suspendTenant(db, params.organisationId),
  });

  const restoreRoute = adminRoute({
    method: 'POST',
    url: '/admin/tenants/:organisationId/restore',
    action: 'tenant.suspend',
    input: { params: OrganisationParamsSchema, body: ReasonOnlyBodySchema },
    output: OrganisationStatusChangeResultSchema,
    audit: { action: 'tenant.restore', target: organisationTarget, tenantCopy: organisationCopy },
    handler: ({ db, params }) => restoreTenant(db, params.organisationId),
  });

  return [listRoute, detailRoute, createRoute, reissueOwnerRoute, suspendRoute, restoreRoute];
}
