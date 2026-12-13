import { ObjectIdSchema, type PlatformRole } from '@aos/shared';
import {
  claimableAttempt,
  CLAIM_ATTEMPT,
  LIMIT_REACHED,
  lockUntil,
  RELEASE_ATTEMPT,
} from '../auth/attempt-claim';
import type { BreachCheck } from '../auth/breach-check';
import { hashPassword, spendPasswordCheckTime, verifyPassword } from '../auth/password';
import { decryptSecret, encryptSecret } from '../auth/secret-box';
import { createToken, hashToken, tokenHashesMatch } from '../auth/tokens';
import { base32Encode, buildOtpauthUri, createTotpSecret, verifyTotp } from '../auth/totp';
import type { AdminAuthDb, AdminAuthTransaction } from '../db/admin-client';
import { AppError, notFound } from '../errors';
import type { FieldKey } from '../field-encryption';
import { enqueuePlatformEmail } from '../email/email-outbox';
import { staffInviteEmail } from '../email/resend-email';
import {
  completeAdminTwoFactor,
  findUsableAdminSession,
  revokeAdminSessions,
  startPendingAdminSession,
  type StoredAdminSession,
} from './admin-session';

/**
 * Admin accounts: sign-in, two-factor, invites and the changes that must end
 * sessions. Everything that touches an admin credential or session lives here,
 * in platform code. Route handlers receive this service, never the client
 * behind it.
 *
 * The primitives are the staff ones (scrypt, TOTP, token hashing, the secret
 * box, the breach check). The accounts, sessions and cookie are separate.
 */

export interface AdminAccountsDependencies {
  adminAuth: AdminAuthDb;
  clock: () => Date;
  encryptionKey: Buffer;
  checkPasswordBreached: BreachCheck;
  /** Invite links point at the admin portal. */
  adminOrigin: string;
  /** Runs only after a completed two-factor sign-in and its audit writes. */
  emailOutboxKey?: FieldKey;
  onSuccessfulSignIn?: (
    transaction: AdminAuthTransaction,
    staffId: string,
    at: Date,
    requestId: string,
    context: { clientAddress: string; userAgent: string },
  ) => Promise<void>;
  onSignInAlertFailure?: (error: unknown) => void;
}

/** The admin audit actions for staff changes. The service writes them; the routes declare them. */
export const STAFF_AUDIT_ACTIONS = {
  invite: 'staff.invite',
  rolesChange: 'staff.roles_change',
  deactivate: 'staff.deactivate',
} as const;

/**
 * Who made a staff change, why, and in which request. The event is written in
 * the change's own transaction, so there is never a change without it
 * (docs/12-platform-admin.md, security control 4).
 */
export interface StaffChangeAudit {
  actorStaffId: string;
  reason: string;
  requestId: string;
}

export interface IssuedAdminToken {
  token: string;
  expiresAt: Date;
}

export type AdminSignInNext = 'two_factor' | 'enrol_two_factor';

/** An admin invite link stops working after this long. Shorter than a customer invite. */
export const ADMIN_INVITE_LIFETIME_MS = 48 * 60 * 60_000;
const INVITE_PATH = '/accept-invite';
const INVITE_SEPARATOR = '.';
const MIN_INVITE_SECRET_LENGTH = 32;
// Failed sign-ins for an email we do not know are still audited, under no one.
const UNKNOWN_STAFF_ID = '000000000000000000000000';

const WRONG_CREDENTIALS = 'Email or password is wrong';
const WRONG_CODE = 'That code is not valid';
const SIGN_IN_FIRST = 'Sign in to continue';
const INVALID_INVITE = 'This invite is not valid or has expired';
const START_ENROLMENT_FIRST = 'Start two-factor setup first';
const ENROLMENT_ALREADY_STARTED =
  'Two-factor setup has already started. Sign in again to start over';
const ENROLMENT_REPLACED =
  'Two-factor setup was started again from another sign-in. Sign in again to start over';
const BREACHED_PASSWORD =
  'This password appears in a known data breach. Choose a different password';

// A renewed invite stores null; a new account never wrote the field. Both mean "not enabled" (L-003).
const TWO_FACTOR_NOT_ENABLED = {
  OR: [{ totpEnabledAt: { isSet: false } }, { totpEnabledAt: null }],
};

const wrongCredentials = () => new AppError('unauthenticated', WRONG_CREDENTIALS);
const wrongCode = () => new AppError('unauthenticated', WRONG_CODE);
const signInFirst = () => new AppError('unauthenticated', SIGN_IN_FIRST);
const invalidInvite = () => new AppError('not_found', INVALID_INVITE);

interface AdminEvent {
  staffId: string;
  action: string;
  targetType: string;
  targetId: string;
}

async function recordStaffChange(
  transaction: AdminAuthTransaction,
  action: string,
  targetStaffId: string,
  audit: StaffChangeAudit,
): Promise<void> {
  await transaction.platformAuditEvent.create({
    data: {
      staffId: audit.actorStaffId,
      action,
      targetType: 'platform_staff',
      targetId: targetStaffId,
      reason: audit.reason,
      requestId: audit.requestId,
    },
    select: { id: true },
  });
}

/** Parses `<staffId>.<secret>`. @returns null when the shape is wrong */
export function parseStaffInviteToken(value: string): { staffId: string; secret: string } | null {
  const parts = value.split(INVITE_SEPARATOR);
  if (parts.length !== 2) return null;
  const [staffId = '', secret = ''] = parts;
  if (!ObjectIdSchema.safeParse(staffId).success) return null;
  if (secret.length < MIN_INVITE_SECRET_LENGTH) return null;
  return { staffId, secret };
}

/**
 * Builds the admin account service.
 *
 * @param dependencies - The admin auth client, clock, TOTP key, breach check and portal origin
 */
export function createAdminAccounts(dependencies: AdminAccountsDependencies) {
  const { adminAuth, clock, encryptionKey, checkPasswordBreached, adminOrigin } = dependencies;

  async function record(event: AdminEvent, requestId: string): Promise<void> {
    await recordOn(adminAuth, event, requestId);
  }

  async function recordOn(
    client:
      Pick<AdminAuthDb, 'platformAuditEvent'> | Pick<AdminAuthTransaction, 'platformAuditEvent'>,
    event: AdminEvent,
    requestId: string,
  ): Promise<void> {
    await client.platformAuditEvent.create({ data: { ...event, requestId } });
  }

  async function claimAttempt(staffId: string, now: Date): Promise<boolean> {
    const claimed = await adminAuth.platformStaff.updateMany({
      where: { id: staffId, ...claimableAttempt(now) },
      data: CLAIM_ATTEMPT,
    });
    return claimed.count === 1;
  }

  /** After a wrong guess: lock at the limit, and audit both. */
  async function recordFailure(staffId: string, now: Date, requestId: string): Promise<void> {
    const target = { staffId, targetType: 'platform_staff', targetId: staffId };
    await record({ ...target, action: 'admin.sign_in_failed' }, requestId);
    const locked = await adminAuth.platformStaff.updateMany({
      where: { id: staffId, ...LIMIT_REACHED },
      data: lockUntil(now),
    });
    if (locked.count === 1) await record({ ...target, action: 'admin.locked' }, requestId);
  }

  async function requirePendingSession(token: string | undefined, now: Date) {
    const session = await findUsableAdminSession(adminAuth, token, now);
    if (!session || session.twoFactorVerifiedAt) throw signInFirst();
    return session;
  }

  /**
   * Stores the step of an accepted code and clears the failure count, unless
   * another request used this step or a later one first. Enabling also needs
   * the secret to still be this session's, in the same update, so a secret
   * swapped in after the check is never turned on.
   */
  async function claimTotpStep(session: StoredAdminSession, step: number, enableAt: Date | null) {
    const claimed = await adminAuth.platformStaff.updateMany({
      where: {
        id: session.staffId,
        ...(enableAt ? { totpEnrolmentSessionId: session.id } : {}),
        AND: [
          {
            OR: [
              { lastTotpStep: { isSet: false } },
              { lastTotpStep: null },
              { lastTotpStep: { lt: step } },
            ],
          },
          ...(enableAt ? [TWO_FACTOR_NOT_ENABLED] : []),
        ],
      },
      data: {
        lastTotpStep: step,
        failedSignInCount: 0,
        lockedUntil: null,
        ...(enableAt ? { totpEnabledAt: enableAt, totpEnrolmentSessionId: null } : {}),
      },
    });
    return claimed.count === 1;
  }

  async function checkCode(
    session: StoredAdminSession,
    code: string,
    enrolling: boolean,
    requestId: string,
  ): Promise<void> {
    const now = clock();
    const staff = await adminAuth.platformStaff.findUnique({
      where: { id: session.staffId },
      select: {
        totpSecretEncrypted: true,
        totpEnrolmentSessionId: true,
        totpEnabledAt: true,
        lastTotpStep: true,
        status: true,
      },
    });
    if (staff?.status !== 'active') throw signInFirst();
    const enabled = staff.totpEnabledAt !== null;
    if (enrolling && enabled) throw new AppError('conflict', 'Two-factor is already set up');
    if (!enrolling && !enabled) throw new AppError('conflict', 'Set up two-factor first');
    if (!staff.totpSecretEncrypted) throw new AppError('conflict', START_ENROLMENT_FIRST);
    if (enrolling && staff.totpEnrolmentSessionId !== session.id) {
      throw new AppError('conflict', ENROLMENT_REPLACED);
    }
    if (!(await claimAttempt(session.staffId, now))) throw wrongCode();

    const secret = decryptSecret(encryptionKey, staff.totpSecretEncrypted, session.staffId);
    const step = verifyTotp(secret, code, now, staff.lastTotpStep);
    const accepted = step !== null && (await claimTotpStep(session, step, enrolling ? now : null));
    if (!accepted) {
      await recordFailure(session.staffId, now, requestId);
      throw wrongCode();
    }
  }

  async function finishSignIn(
    session: StoredAdminSession,
    actions: readonly string[],
    requestId: string,
    context: { clientAddress: string; userAgent: string },
  ): Promise<IssuedAdminToken> {
    let alertError: unknown;
    const issued = await adminAuth.$transaction(async (transaction) => {
      const completed = await completeAdminTwoFactor(transaction, session.id, clock());
      for (const action of actions) {
        await recordOn(
          transaction,
          {
            staffId: session.staffId,
            action,
            targetType: 'platform_staff',
            targetId: session.staffId,
          },
          requestId,
        );
      }
      if (dependencies.onSuccessfulSignIn) {
        // Persist the alert in the same transaction. Delivery itself remains asynchronous.
        try {
          await dependencies.onSuccessfulSignIn(
            transaction,
            session.staffId,
            clock(),
            requestId,
            context,
          );
        } catch (error) {
          alertError = error;
        }
      }
      return completed;
    });
    if (alertError) dependencies.onSignInAlertFailure?.(alertError);
    return issued;
  }

  return {
    /**
     * Checks the password and starts a session that still needs two-factor.
     * An unknown email, a wrong password, a locked or inactive account all get
     * the same answer and take the same time.
     *
     * @throws AppError unauthenticated
     */
    async signIn(
      credentials: { email: string; password: string },
      requestId: string,
    ): Promise<IssuedAdminToken & { next: AdminSignInNext }> {
      const now = clock();
      const staff = await adminAuth.platformStaff.findUnique({
        where: { email: credentials.email },
        select: { id: true, passwordHash: true, status: true, totpEnabledAt: true },
      });
      if (staff?.status !== 'active' || !staff.passwordHash) {
        await spendPasswordCheckTime(credentials.password);
        const staffId = staff?.id ?? UNKNOWN_STAFF_ID;
        await record(
          {
            staffId,
            action: 'admin.sign_in_failed',
            targetType: 'platform_staff',
            targetId: staffId,
          },
          requestId,
        );
        throw wrongCredentials();
      }
      if (!(await claimAttempt(staff.id, now))) {
        await spendPasswordCheckTime(credentials.password);
        await record(
          {
            staffId: staff.id,
            action: 'admin.sign_in_refused_locked',
            targetType: 'platform_staff',
            targetId: staff.id,
          },
          requestId,
        );
        throw wrongCredentials();
      }
      if (!(await verifyPassword(credentials.password, staff.passwordHash))) {
        await recordFailure(staff.id, now, requestId);
        throw wrongCredentials();
      }
      // A right password gives its attempt back. Only a right code clears the count,
      // so a stolen password does not buy unlimited guesses at the code.
      await adminAuth.platformStaff.update({
        where: { id: staff.id },
        data: RELEASE_ATTEMPT,
        select: { id: true },
      });
      const session = await startPendingAdminSession(adminAuth, staff.id, now);
      return { ...session, next: staff.totpEnabledAt ? 'two_factor' : 'enrol_two_factor' };
    },

    /** @throws AppError unauthenticated for a missing session or a wrong, replayed or locked code */
    async verifyTwoFactor(
      token: string | undefined,
      code: string,
      requestId: string,
      context: { clientAddress: string; userAgent: string },
    ): Promise<IssuedAdminToken> {
      const session = await requirePendingSession(token, clock());
      await checkCode(session, code, false, requestId);
      return finishSignIn(session, ['admin.sign_in'], requestId, context);
    },

    /**
     * Creates a TOTP secret for an admin who has none confirmed yet. Each
     * pending session may do this once, so whoever holds a pending session
     * cannot swap the secret behind the person's back: starting over needs the
     * password again. The pending session's 10 minutes bound the setup.
     *
     * @returns The secret in base32 and the otpauth link, shown once
     */
    async startEnrolment(
      token: string | undefined,
    ): Promise<{ secret: string; otpauthUri: string }> {
      const now = clock();
      const session = await requirePendingSession(token, now);
      const started = await adminAuth.platformSession.updateMany({
        where: {
          id: session.id,
          OR: [{ enrolmentStartedAt: { isSet: false } }, { enrolmentStartedAt: null }],
        },
        data: { enrolmentStartedAt: now },
      });
      if (started.count !== 1) throw new AppError('conflict', ENROLMENT_ALREADY_STARTED);
      const secret = createTotpSecret();
      const stored = await adminAuth.platformStaff.updateMany({
        where: { id: session.staffId, status: 'active', ...TWO_FACTOR_NOT_ENABLED },
        data: {
          totpSecretEncrypted: encryptSecret(encryptionKey, secret, session.staffId),
          totpEnrolmentSessionId: session.id,
        },
      });
      if (stored.count !== 1) throw new AppError('conflict', 'Two-factor is already set up');
      return { secret: base32Encode(secret), otpauthUri: buildOtpauthUri(secret) };
    },

    async confirmEnrolment(
      token: string | undefined,
      code: string,
      requestId: string,
      context: { clientAddress: string; userAgent: string },
    ): Promise<IssuedAdminToken> {
      const session = await requirePendingSession(token, clock());
      await checkCode(session, code, true, requestId);
      return finishSignIn(session, ['admin.two_factor_enrol', 'admin.sign_in'], requestId, context);
    },

    /** Ends the session on this browser. Safe to call with no session. */
    async signOut(token: string | undefined, requestId: string): Promise<void> {
      const now = clock();
      const session = await findUsableAdminSession(adminAuth, token, now);
      if (!session) return;
      await adminAuth.platformSession.update({
        where: { id: session.id },
        data: { revokedAt: now },
        select: { id: true },
      });
      if (!session.twoFactorVerifiedAt) return;
      await record(
        {
          staffId: session.staffId,
          action: 'admin.sign_out',
          targetType: 'platform_staff',
          targetId: session.staffId,
        },
        requestId,
      );
    },

    /**
     * Accepts an admin invite: sets the name and password, activates the
     * account, and starts a pending session so the person enrols two-factor
     * in the same step. Nothing is reachable until that is done.
     *
     * @throws AppError not_found for any invalid, used or expired invite; invalid_input for a breached password
     */
    async acceptInvite(
      body: { token: string; name: string; password: string },
      requestId: string,
    ): Promise<IssuedAdminToken & { next: 'enrol_two_factor' }> {
      const now = clock();
      const invite = parseStaffInviteToken(body.token);
      if (!invite) throw invalidInvite();
      const staff = await adminAuth.platformStaff.findUnique({
        where: { id: invite.staffId },
        select: { id: true, status: true, inviteTokenHash: true, inviteExpiresAt: true },
      });
      const acceptable =
        staff?.status === 'invited' &&
        staff.inviteTokenHash !== null &&
        staff.inviteExpiresAt !== null &&
        staff.inviteExpiresAt.getTime() > now.getTime() &&
        tokenHashesMatch(staff.inviteTokenHash, hashToken(invite.secret));
      if (!acceptable) throw invalidInvite();

      if (await checkPasswordBreached(body.password)) {
        throw new AppError('invalid_input', BREACHED_PASSWORD, {
          issues: [{ path: 'body.password', message: BREACHED_PASSWORD }],
        });
      }
      const passwordHash = await hashPassword(body.password);
      const activated = await adminAuth.platformStaff.updateMany({
        where: { id: staff.id, status: 'invited', inviteTokenHash: staff.inviteTokenHash },
        data: {
          name: body.name,
          passwordHash,
          status: 'active',
          inviteTokenHash: null,
          inviteExpiresAt: null,
          // A renewed invite starts two-factor again: the old authenticator may be gone.
          totpEnabledAt: null,
          totpSecretEncrypted: null,
          totpEnrolmentSessionId: null,
          lastTotpStep: null,
        },
      });
      if (activated.count !== 1) throw invalidInvite();
      await record(
        {
          staffId: staff.id,
          action: 'admin.invite_accept',
          targetType: 'platform_staff',
          targetId: staff.id,
        },
        requestId,
      );
      const session = await startPendingAdminSession(adminAuth, staff.id, now);
      return { ...session, next: 'enrol_two_factor' };
    },

    /**
     * Invites a member of our staff, or renews the invite of someone invited
     * or deactivated before. The secret is returned once, inside the link.
     * The invite and its audit event commit together.
     *
     * @throws AppError conflict when the person is already active
     */
    async inviteStaff(
      invitation: { email: string; name: string; roles: PlatformRole[] },
      audit: StaffChangeAudit,
    ): Promise<{ staffId: string; inviteUrl: string }> {
      const now = clock();
      const secret = createToken();
      const invite = {
        roles: invitation.roles,
        status: 'invited' as const,
        inviteTokenHash: hashToken(secret),
        inviteExpiresAt: new Date(now.getTime() + ADMIN_INVITE_LIFETIME_MS),
      };
      const staffId = await adminAuth.$transaction(async (transaction) => {
        const existing = await transaction.platformStaff.findUnique({
          where: { email: invitation.email },
          select: { id: true, status: true },
        });
        if (existing?.status === 'active') {
          throw new AppError('conflict', 'This person already has admin access', {
            logContext: { staffId: existing.id },
          });
        }
        const staff = existing
          ? await transaction.platformStaff.update({
              where: { id: existing.id },
              data: invite,
              select: { id: true },
            })
          : await transaction.platformStaff.create({
              data: { ...invite, email: invitation.email, name: invitation.name },
              select: { id: true },
            });
        await recordStaffChange(transaction, STAFF_AUDIT_ACTIONS.invite, staff.id, audit);
        if (dependencies.emailOutboxKey) {
          await enqueuePlatformEmail(
            transaction,
            dependencies.emailOutboxKey,
            staffInviteEmail(
              invitation.email,
              `${adminOrigin}${INVITE_PATH}#token=${[staff.id, secret].join(INVITE_SEPARATOR)}`,
            ),
          );
        }
        return staff.id;
      });
      return {
        staffId,
        inviteUrl: `${adminOrigin}${INVITE_PATH}#token=${[staffId, secret].join(INVITE_SEPARATOR)}`,
      };
    },

    /**
     * Changes a staff member's roles and ends their sessions. The change, the
     * revocation and the audit event commit together.
     *
     * @throws AppError not_found; conflict for a deactivated person or a platform
     *   owner removing their own owner role
     */
    async changeRoles(
      change: { staffId: string; roles: PlatformRole[] },
      audit: StaffChangeAudit,
    ): Promise<{ staffId: string }> {
      return adminAuth.$transaction(async (transaction) => {
        const staff = await transaction.platformStaff.findUnique({
          where: { id: change.staffId },
          select: { id: true, status: true, roles: true },
        });
        if (!staff) throw notFound('Staff member');
        if (staff.status === 'deactivated') {
          throw new AppError('conflict', 'This person is deactivated');
        }
        const removesOwnOwnerRole =
          staff.id === audit.actorStaffId &&
          staff.roles.includes('platform_owner') &&
          !change.roles.includes('platform_owner');
        if (removesOwnOwnerRole) {
          throw new AppError('conflict', 'You cannot remove your own platform owner role');
        }
        await transaction.platformStaff.update({
          where: { id: staff.id },
          data: { roles: change.roles },
          select: { id: true },
        });
        await revokeAdminSessions(transaction, staff.id, clock());
        await recordStaffChange(transaction, STAFF_AUDIT_ACTIONS.rolesChange, staff.id, audit);
        return { staffId: staff.id };
      });
    },

    /**
     * Removes a staff member's access the moment it is no longer needed:
     * deactivates the account, cancels any invite, and ends every session. The
     * change, the revocation and the audit event commit together.
     *
     * @throws AppError not_found; conflict for oneself or a person already deactivated
     */
    async deactivate(staffId: string, audit: StaffChangeAudit): Promise<{ staffId: string }> {
      if (staffId === audit.actorStaffId) {
        throw new AppError('conflict', 'You cannot deactivate yourself');
      }
      return adminAuth.$transaction(async (transaction) => {
        const deactivated = await transaction.platformStaff.updateMany({
          where: { id: staffId, status: { in: ['invited', 'active'] } },
          data: { status: 'deactivated', inviteTokenHash: null, inviteExpiresAt: null },
        });
        if (deactivated.count !== 1) throw notFound('Staff member');
        await revokeAdminSessions(transaction, staffId, clock());
        await recordStaffChange(transaction, STAFF_AUDIT_ACTIONS.deactivate, staffId, audit);
        return { staffId };
      });
    },

    /**
     * Creates the first platform owner. Used only by the bootstrap script.
     *
     * @returns The new staff ID
     * @throws AppError conflict when any platform owner already exists
     */
    async createFirstOwner(owner: { email: string; name: string; password: string }) {
      const owners = await adminAuth.platformStaff.count({
        where: { roles: { has: 'platform_owner' } },
      });
      if (owners > 0) throw new AppError('conflict', 'A platform owner already exists');
      if (await checkPasswordBreached(owner.password)) {
        throw new AppError('invalid_input', BREACHED_PASSWORD);
      }
      const created = await adminAuth.platformStaff.create({
        data: {
          email: owner.email,
          name: owner.name,
          passwordHash: await hashPassword(owner.password),
          roles: ['platform_owner'],
          status: 'active',
        },
        select: { id: true },
      });
      await record(
        {
          staffId: created.id,
          action: 'admin.owner_bootstrap',
          targetType: 'platform_staff',
          targetId: created.id,
        },
        'bootstrap',
      );
      return created.id;
    },
  };
}

export type AdminAccounts = ReturnType<typeof createAdminAccounts>;
