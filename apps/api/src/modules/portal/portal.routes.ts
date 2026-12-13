import {
  ChangeAiReadingBodySchema,
  ConsentChangeResultSchema,
  ConsentNoticeSchema,
  GiveConsentBodySchema,
  PortalAccountChangeResultSchema,
  PortalCodeSentResultSchema,
  PortalInviteResultSchema,
  PortalInviteStartBodySchema,
  PortalInviteVerifyBodySchema,
  PortalMeSchema,
  PortalSignedInResultSchema,
  PortalSignedOutResultSchema,
  PortalSignInStartBodySchema,
  PortalSignInStartResultSchema,
  PortalSignInVerifyBodySchema,
  RecordPaperConsentBodySchema,
  StudentParamsSchema,
  StudentPortalStatusSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { FieldKey } from '../../platform/field-encryption';
import { portalInviteEmail, type EmailSender } from '../../platform/email/resend-email';
import { enqueueTenantEmail } from '../../platform/email/email-outbox';
import { AppError } from '../../platform/errors';
import type { PortalRoutes } from '../../platform/http/portal-route';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import type { PortalAuth } from '../../platform/portal-auth/portal-auth';
import { CONSENT_NOTICE } from '../consent';
import { findActorMemberId } from '../members';
import {
  disablePortalAccount,
  invitePortalAccount,
  readPortalStatus,
  recordPaperConsent,
} from './portal-accounts.service';
import {
  changePortalAiReading,
  givePortalConsent,
  readPortalMe,
  withdrawPortalConsent,
} from './portal-me.service';
import { staffRecordRoutes, studentRecordRoutes } from './portal-records.routes';
import type { DocumentStorage } from '../../platform/storage/storage';

export interface PortalStaffDependencies {
  clock: () => Date;
  /** Invite links point at the portal. Undefined when the portal is not configured. */
  portalOrigin: string | undefined;
  /** Opens the sealed visa history for the audited reveal. */
  fieldKey: FieldKey;
  emailSender?: EmailSender;
  requireEmail?: boolean;
}

const studentResource = (result: { studentId: string }) => ({
  type: 'student',
  id: result.studentId,
});

/**
 * The staff side of the student portal, on the student record: invite,
 * status, disable, and consent recorded from paper.
 *
 * @param dependencies - The clock and the portal's origin
 * @returns The routes, for routes.ts
 */
export function portalStaffRoutes(dependencies: PortalStaffDependencies): RegisteredRoute[] {
  const { clock, portalOrigin, fieldKey, emailSender, requireEmail } = dependencies;
  return [
    ...staffRecordRoutes({ clock, fieldKey }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/portal-invite',
      action: 'portal.invite',
      input: { params: StudentParamsSchema },
      output: PortalInviteResultSchema,
      audit: { action: 'portal.invite', resource: studentResource },
      onInTransaction: emailSender
        ? async ({ db, actor, result }) => {
            const invite = result as unknown as {
              inviteUrl?: string;
              email: string;
              emailStatus?: 'queued' | 'accepted' | 'rejected' | 'unknown';
            };
            const url = invite.inviteUrl;
            if (url) {
              await enqueueTenantEmail(
                db,
                fieldKey,
                actor.orgId,
                portalInviteEmail(invite.email, url),
              );
              invite.inviteUrl = undefined;
              invite.emailStatus = 'queued';
            }
          }
        : undefined,
      handler: async ({ db, actor, params }) => {
        if (requireEmail && !emailSender) {
          throw new AppError('unavailable', 'Invitation email is not configured');
        }
        const invite = await invitePortalAccount(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          params.studentId,
          { now: clock(), portalOrigin },
        );
        if (!emailSender) return invite;
        const account = await db.portalAccount.findUnique({
          where: { id: invite.accountId },
          select: { email: true },
        });
        if (!account) throw new Error('Invited portal account missing after creation');
        return { ...invite, email: account.email };
      },
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/portal',
      action: 'student.read',
      input: { params: StudentParamsSchema },
      output: StudentPortalStatusSchema,
      handler: async ({ db, actor, params }) =>
        readPortalStatus(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          params.studentId,
          portalOrigin,
        ),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/portal/disable',
      action: 'portal.invite',
      // Open while suspended: removing access is never blocked.
      allowedWhileSuspended: true,
      input: { params: StudentParamsSchema },
      output: PortalAccountChangeResultSchema,
      audit: { action: 'portal.disable', resource: studentResource },
      handler: async ({ db, actor, params }) =>
        disablePortalAccount(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          params.studentId,
          clock(),
        ),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/consents',
      action: 'consent.record',
      input: { params: StudentParamsSchema, body: RecordPaperConsentBodySchema },
      output: ConsentChangeResultSchema,
      audit: { action: 'consent.record', resource: studentResource },
      handler: async ({ db, actor, params, body }) =>
        recordPaperConsent(
          db,
          { actor, memberId: await findActorMemberId(db, actor) },
          { studentId: params.studentId, body, fieldKey },
          clock(),
        ),
    }),
  ];
}

export interface StudentPortalDependencies {
  clock: () => Date;
  /** portalRoute and portalPublicRoute, bound to the portal session resolver. */
  routes: PortalRoutes;
  /** Portal sign-in operations. The routes never get a client that can read a session or code. */
  auth: PortalAuth;
  /** Student uploads, through the same signed tickets and checks as staff uploads. */
  storage: DocumentStorage;
  /** The country packs, for the sponsor list. */
  packs: PackLibrary;
  /** Seals and opens the profile's visa history. */
  fieldKey: FieldKey;
  /** The student's sign-in link points at the portal. Undefined when not configured. */
  portalOrigin: string | undefined;
}

// Per address, on top of the server-wide limit. The code's own tries and the
// hourly cap on codes protect an account; this protects the service.
const PORTAL_AUTH_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };

/**
 * The student portal's own routes: sign-in steps, the student's status, the
 * consent notice, and giving, changing or withdrawing consent.
 *
 * @param dependencies - The clock, the portal route declarations and sign-in operations
 * @returns The routes, for routes.ts
 */
export function studentPortalRoutes(dependencies: StudentPortalDependencies): RegisteredRoute[] {
  const { clock, auth, portalOrigin, fieldKey } = dependencies;
  const { portalRoute, portalPublicRoute } = dependencies.routes;
  return [
    ...studentRecordRoutes(dependencies),
    portalPublicRoute({
      method: 'POST',
      url: '/portal/auth/invite/start',
      input: { body: PortalInviteStartBodySchema },
      output: PortalCodeSentResultSchema,
      rateLimit: PORTAL_AUTH_RATE_LIMIT,
      handler: async ({ body, requestId }) => {
        const sent = await auth.startInvite(body.token, requestId);
        return { maskedEmail: sent.maskedEmail, expiresAt: sent.expiresAt.toISOString() };
      },
    }),
    portalPublicRoute({
      method: 'POST',
      url: '/portal/auth/invite/verify',
      input: { body: PortalInviteVerifyBodySchema },
      output: PortalSignedInResultSchema,
      rateLimit: PORTAL_AUTH_RATE_LIMIT,
      handler: async ({ body, portalCookie, requestId }) => {
        const session = await auth.verifyInvite(body, requestId);
        portalCookie.write(session.token, session.expiresAt);
        return { next: 'home' as const };
      },
    }),
    portalPublicRoute({
      method: 'POST',
      url: '/portal/auth/sign-in/start',
      input: { body: PortalSignInStartBodySchema },
      output: PortalSignInStartResultSchema,
      rateLimit: PORTAL_AUTH_RATE_LIMIT,
      handler: async ({ body, requestId }) => {
        await auth.startSignIn(body, requestId);
        return { next: 'enter_code' as const };
      },
    }),
    portalPublicRoute({
      method: 'POST',
      url: '/portal/auth/sign-in/verify',
      input: { body: PortalSignInVerifyBodySchema },
      output: PortalSignedInResultSchema,
      rateLimit: PORTAL_AUTH_RATE_LIMIT,
      handler: async ({ body, portalCookie, requestId }) => {
        const session = await auth.verifySignIn(body, requestId);
        portalCookie.write(session.token, session.expiresAt);
        return { next: 'home' as const };
      },
    }),
    portalPublicRoute({
      method: 'POST',
      url: '/portal/auth/sign-out',
      output: PortalSignedOutResultSchema,
      handler: async ({ portalCookie, requestId }) => {
        await auth.signOut(portalCookie.read(), requestId);
        portalCookie.clear();
        return { next: 'sign_in' as const };
      },
    }),
    // Public: the notice holds no tenant data, and a guardian may read it before signing in.
    portalPublicRoute({
      method: 'GET',
      url: '/portal/consent/notice',
      output: ConsentNoticeSchema,
      handler: () => Promise.resolve(CONSENT_NOTICE),
    }),
    portalRoute({
      method: 'GET',
      url: '/portal/me',
      output: PortalMeSchema,
      handler: ({ db, directory, student }) => readPortalMe(db, directory, student, portalOrigin),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/consent',
      // Open while suspended: consent stays the student's to give, change or withdraw.
      allowedWhileSuspended: true,
      input: { body: GiveConsentBodySchema },
      output: ConsentChangeResultSchema,
      audit: { action: 'consent.give', resource: studentResource },
      handler: ({ db, student, body }) => givePortalConsent(db, fieldKey, student, body, clock()),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/consent/ai-reading',
      // Open while suspended: consent stays the student's to give, change or withdraw.
      allowedWhileSuspended: true,
      input: { body: ChangeAiReadingBodySchema },
      output: ConsentChangeResultSchema,
      audit: { action: 'consent.ai_change', resource: studentResource },
      handler: ({ db, student, body }) =>
        changePortalAiReading(db, fieldKey, student, body.aiReadingAccepted, clock()),
    }),
    portalRoute({
      method: 'POST',
      url: '/portal/consent/withdraw',
      // Open while suspended: consent stays the student's to give, change or withdraw.
      allowedWhileSuspended: true,
      output: ConsentChangeResultSchema,
      audit: { action: 'consent.withdraw', resource: studentResource },
      handler: ({ db, student }) => withdrawPortalConsent(db, student, clock()),
    }),
  ];
}
