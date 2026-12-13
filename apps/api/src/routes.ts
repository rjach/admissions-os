import { adminAuditRoutes } from './modules/admin-audit';
import type { AiGatewayDeps } from './modules/ai';
import { adminAuthRoutes } from './modules/admin-auth';
import { adminBillingRoutes } from './modules/admin-billing';
import { adminFlagRoutes } from './modules/admin-flags';
import { adminStaffRoutes } from './modules/admin-staff';
import { adminSupportRoutes } from './modules/admin-support';
import { adminTenantRoutes } from './modules/admin-tenants';
import { applicationRoutes } from './modules/applications';
import { auditRoutes } from './modules/audit';
import { authRoutes } from './modules/auth';
import {
  adminInvoiceRoutes,
  billingRoutes,
  createPlanLookup,
  createPlanNameLookup,
  type PlatformInvoicing,
} from './modules/billing';
import { complianceRoutes } from './modules/compliance';
import { agreementRoutes, documentRoutes } from './modules/documents';
import { feeRoutes } from './modules/fees';
import { homeRoutes } from './modules/home';
import { leadRoutes } from './modules/leads';
import { messagingRoutes, type WhatsAppSetup } from './modules/messaging';
import { inviteMember, memberRoutes } from './modules/members';
import { organisationRoutes } from './modules/organisation';
import {
  adminOrganisationDataRequestRoutes,
  organisationDataRoutes,
} from './modules/organisation-data';
import { portalStaffRoutes, studentPortalRoutes } from './modules/portal';
import { providerRoutes } from './modules/providers';
import { studentRoutes } from './modules/students';
import { supportAccessRoutes } from './modules/support-access';
import { taskRoutes } from './modules/tasks';
import { templateRoutes } from './modules/templates';
import { toolRoutes } from './modules/tools';
import { visaRoutes } from './modules/visa';
import type { AdminAccounts } from './platform/admin-auth/admin-accounts';
import { createStaffAuth, type StaffAuthDependencies } from './platform/auth/staff-auth';
import { createSupportSessions, type SupportSessions } from './platform/auth/support-session';
import { deriveFieldKey, type FieldKey } from './platform/field-encryption';
import type { EmailSender } from './platform/email/resend-email';
import type { PortalAuthDependencies } from './platform/portal-auth/portal-auth';
import { healthRoute, readyRoute } from './platform/http/health';
import { createPortalRoutes } from './platform/http/portal-route';
import { createPortalAuth } from './platform/portal-auth/portal-auth';
import type { PortalCodeSender } from './platform/portal-auth/portal-code-sender';
import { createPortalSessionResolver } from './platform/portal-auth/portal-session';
import type { RegisteredRoute } from './platform/http/route';
import { resendWebhookRoute } from './platform/email/resend-webhook';
import {
  createNewTenantProvisioning,
  createOwnerInviteReissue,
} from './platform/provisioning/new-tenant';
import type { UploadCheckDependencies } from './platform/storage/check-upload';
import type { DocumentStorage } from './platform/storage/storage';
import type { PackLibrary } from '@aos/shared/packs';

export interface RouteListDependencies extends StaffAuthDependencies {
  /** Invite links point at the web app. */
  webOrigin: string;
  /** Present only when the admin portal is configured (ADMIN_ORIGIN is set). */
  adminAccounts?: AdminAccounts;
  /** Student documents. Reports "storage not configured" when no credentials are set. */
  storage: DocumentStorage;
  /** The malware scanner. Without clamd every scan fails and uploads stay in quarantine. */
  scan: UploadCheckDependencies['scan'];
  /** For the upload check's own lines: storage keys and reasons, never file content. */
  logger: UploadCheckDependencies['logger'];
  /** The validated country packs, loaded at start-up. */
  packs: PackLibrary;
  /** The AI gateway. Absent in tests that need none: AI reading then reports `not_set_up`. */
  ai?: AiGatewayDeps;
  /**
   * The student portal. Absent: no /portal/ route is served and staff cannot invite
   * students; the portal panel and paper consent on the student record still work.
   */
  portal?: StudentPortalSetup;
  /** WhatsApp (area 9). Absent: off, as in production without WHATSAPP_MODE. */
  whatsApp?: WhatsAppSetup;
  /** Our billing (area 11). Absent: no seller details, so issuing is refused. */
  billing?: BillingSetup;
  emailSender?: EmailSender;
  resendWebhookSecret?: string;
  requireEmail?: boolean;
}

export interface BillingSetup {
  /** How our invoices are issued, from configuration. */
  invoicing: PlatformInvoicing;
}

const BILLING_OFF: BillingSetup = {
  invoicing: { approved: false, seller: null, bank: null, paymentDays: 0 },
};

export interface StudentPortalSetup {
  /** PORTAL_ORIGIN. Invite links point at it. Undefined: staff cannot invite students. */
  origin: string | undefined;
  /** Secure, `__Host-` portal cookie, from usesSecurePortalCookies. */
  secureCookies: boolean;
  /** How codes reach the student. Null: sign-in steps answer `unavailable`. */
  sendCode: PortalCodeSender | null;
  /** True for a real sender (platform/portal-auth). */
  deliverSignInCodeInBackground?: boolean;
  onCodeDeliveryFailure?: (error: unknown) => void;
  enqueueCodeInTransaction?: PortalAuthDependencies['enqueueCodeInTransaction'];
}

function portalRoutes(
  dependencies: RouteListDependencies,
  portal: StudentPortalSetup,
  fieldKey: FieldKey,
): RegisteredRoute[] {
  const { db, clock } = dependencies;
  return studentPortalRoutes({
    clock,
    storage: dependencies.storage,
    packs: dependencies.packs,
    fieldKey,
    portalOrigin: portal.origin,
    routes: createPortalRoutes({
      resolvePortalSession: createPortalSessionResolver(db, clock, portal.secureCookies),
      secureCookies: portal.secureCookies,
    }),
    auth: createPortalAuth({
      db,
      clock,
      sendCode: portal.sendCode,
      ...(portal.enqueueCodeInTransaction
        ? { enqueueCodeInTransaction: portal.enqueueCodeInTransaction }
        : {}),
      ...(portal.deliverSignInCodeInBackground ? { deliverSignInCodeInBackground: true } : {}),
      ...(portal.onCodeDeliveryFailure
        ? { onCodeDeliveryFailure: portal.onCodeDeliveryFailure }
        : {}),
    }),
  });
}

function adminPortalRoutes(
  dependencies: RouteListDependencies,
  adminAccounts: AdminAccounts,
  supportSessions: SupportSessions,
  fieldKey: FieldKey,
): RegisteredRoute[] {
  return [
    ...adminAuthRoutes({ adminAccounts }),
    ...adminStaffRoutes({
      adminAccounts,
      ...(dependencies.emailSender ? { emailSender: dependencies.emailSender } : {}),
      ...(dependencies.requireEmail ? { requireEmail: true } : {}),
    }),
    ...adminTenantRoutes({
      clock: dependencies.clock,
      fieldKey,
      ...(dependencies.emailSender ? { emailSender: dependencies.emailSender } : {}),
      ...(dependencies.requireEmail ? { requireEmail: true } : {}),
      provisionNewTenant: createNewTenantProvisioning({
        db: dependencies.db,
        inviteOwner: inviteMember,
        webOrigin: dependencies.webOrigin,
      }),
      reissueOwnerInvite: createOwnerInviteReissue({
        ...(dependencies.emailSender ? { emailOutboxKey: fieldKey } : {}),
        db: dependencies.db,
        inviteOwner: inviteMember,
        webOrigin: dependencies.webOrigin,
      }),
    }),
    ...adminBillingRoutes({ clock: dependencies.clock }),
    ...adminInvoiceRoutes({
      clock: dependencies.clock,
      packs: dependencies.packs,
      invoicing: (dependencies.billing ?? BILLING_OFF).invoicing,
    }),
    ...adminFlagRoutes(),
    ...adminSupportRoutes({
      clock: dependencies.clock,
      supportSessions,
      webOrigin: dependencies.webOrigin,
    }),
    ...adminOrganisationDataRequestRoutes({ clock: dependencies.clock }),
    ...adminAuditRoutes(),
  ];
}

/**
 * Every route the API serves. A module adds its routes here by exporting a
 * list from its index.ts. Nothing is served that is not in this list.
 *
 * The full database is used here only to build platform/auth's sign-in
 * operations and the readiness check. Modules get those operations, never the client.
 *
 * @param dependencies - What the modules need beyond the request pipeline
 */
export function createRoutes(dependencies: RouteListDependencies): readonly RegisteredRoute[] {
  const auth = createStaffAuth(dependencies);
  const supportSessions = createSupportSessions(dependencies);
  const { adminAccounts, clock } = dependencies;
  const fieldKey = deriveFieldKey(dependencies.encryptionKey);
  // Plans are global: the module gets lookups, never the global client.
  const plans = {
    findPlan: createPlanLookup(dependencies.db.global),
    planNames: createPlanNameLookup(dependencies.db.global),
  };
  return [
    healthRoute,
    readyRoute(() => dependencies.db.ping()),
    ...authRoutes({ auth, startSupportSession: supportSessions.start }),
    ...memberRoutes({
      clock: dependencies.clock,
      webOrigin: dependencies.webOrigin,
      revokeMemberSessions: auth.revokeMemberSessions,
      fieldKey,
      ...(dependencies.emailSender ? { emailSender: dependencies.emailSender } : {}),
      ...(dependencies.requireEmail ? { requireEmail: true } : {}),
    }),
    ...auditRoutes(),
    ...supportAccessRoutes({ clock, revokeSupportSessions: supportSessions.revokeForRequest }),
    ...organisationRoutes({ clock }),
    ...organisationDataRoutes({
      clock,
      storage: dependencies.storage,
      alerts: dependencies.logger,
    }),
    ...leadRoutes({ clock, fieldKey }),
    ...studentRoutes({ fieldKey }),
    ...taskRoutes({ clock }),
    ...homeRoutes({ clock }),
    ...toolRoutes({ clock, packs: dependencies.packs }),
    ...documentRoutes({
      storage: dependencies.storage,
      scan: dependencies.scan,
      logger: dependencies.logger,
      packs: dependencies.packs,
      fieldKey,
      clock,
      ...(dependencies.ai ? { ai: dependencies.ai } : {}),
    }),
    ...agreementRoutes({ storage: dependencies.storage, clock }),
    ...templateRoutes({ clock }),
    ...providerRoutes({ clock }),
    ...applicationRoutes({ clock, packs: dependencies.packs }),
    ...visaRoutes({ clock, packs: dependencies.packs, fieldKey }),
    ...feeRoutes({ clock, packs: dependencies.packs }),
    ...complianceRoutes({ storage: dependencies.storage, packs: dependencies.packs, clock }),
    ...portalStaffRoutes({
      clock,
      portalOrigin: dependencies.portal?.origin,
      fieldKey,
      ...(dependencies.emailSender ? { emailSender: dependencies.emailSender } : {}),
      ...(dependencies.requireEmail ? { requireEmail: true } : {}),
    }),
    ...messagingRoutes({
      setup: dependencies.whatsApp ?? { mode: 'off' },
      fieldKey,
      clock,
      portalOrigin: dependencies.portal?.origin,
      ai: dependencies.ai,
    }),
    ...billingRoutes({ clock, plans, packs: dependencies.packs }),
    ...(dependencies.portal ? portalRoutes(dependencies, dependencies.portal, fieldKey) : []),
    ...(adminAccounts
      ? adminPortalRoutes(dependencies, adminAccounts, supportSessions, fieldKey)
      : []),
    ...(dependencies.resendWebhookSecret
      ? [resendWebhookRoute(dependencies.resendWebhookSecret, dependencies.clock)]
      : []),
  ];
}
