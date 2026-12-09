import type {
  AcceptInviteBody,
  AcceptInviteResult,
  Session,
  SignInBody,
  SignInResult,
} from '@aos/shared';
import { recordAudit, type AuditedChange } from '../audit/audit';
import type { BreachCheck } from './breach-check';
import { MAX_AUDITED_INVITE_FAILURES, parseInviteToken } from './invite-token';
import {
  findActiveMembership,
  findActiveMemberships,
  runInOrganisation,
} from './organisation-scope';
import { hashPassword, spendPasswordCheckTime, verifyPassword } from './password';
import { decryptSecret, encryptSecret } from './secret-box';
import {
  completeTwoFactor,
  ENROLMENT_WINDOW_MS,
  findUsableSession,
  revokeSessionsInOrganisation,
  startPendingSession,
  type Clock,
  type StaffSessionActor,
  type StoredSession,
  type SupportSessionActor,
} from './session';
import { recordSupportSessionEvent, SUPPORT_SESSION_SIGN_OUT_ACTION } from './support-session';
import { hashToken, tokenHashesMatch } from './tokens';
import { base32Encode, buildOtpauthUri, createTotpSecret, verifyTotp } from './totp';
import type { Actor } from '../context';
import type { Database, GlobalDb } from '../db/database';
import { AppError, notFound } from '../errors';
import { claimAttempt, releaseAttempt, settleFailedAttempt } from './lockout';

/**
 * Staff sign-in: password, then a TOTP code, then a session. Every refusal a
 * stranger could see says as little as possible: an unknown email, a wrong
 * password and a locked account all get the same answer.
 */

export interface AuthContext {
  now: Date;
  requestId: string;
}

export interface TwoFactorContext extends AuthContext {
  encryptionKey: Buffer;
}

/** A new cookie value for the route to set. Never returned in a response body. */
export interface IssuedSessionToken {
  token: string;
  expiresAt: Date;
}

const WRONG_CREDENTIALS = 'Email or password is wrong';
const WRONG_CODE = 'That code is not valid';
const SIGN_IN_FIRST = 'Sign in to continue';
const INVALID_INVITE = 'This invite is not valid or has expired';
const BREACHED_PASSWORD =
  'This password appears in a known data breach. Choose a different password';
// Invite acceptance outside a session runs before anyone is known. The context
// needs a user ID, and a failed try is audited under this one.
const UNKNOWN_PERSON = '000000000000000000000000';

const ENROLMENT_ALREADY_STARTED =
  'Two-factor setup has already started. Sign in again to start over';
const ENROLMENT_EXPIRED = 'Two-factor setup has expired. Sign in again to start over';
const START_ENROLMENT_FIRST = 'Start two-factor setup first';
const ENROLMENT_REPLACED =
  'Two-factor setup was started again from another sign-in. Sign in again to start over';

const wrongCredentials = () => new AppError('unauthenticated', WRONG_CREDENTIALS);
const wrongCode = () => new AppError('unauthenticated', WRONG_CODE);
const signInFirst = () => new AppError('unauthenticated', SIGN_IN_FIRST);
const invalidInvite = () => new AppError('not_found', INVALID_INVITE);

/** What a support session is called to the organisation: never a person's name. */
export const SUPPORT_DISPLAY_NAME = 'Admissions OS support';

async function auditInOrganisation(
  db: Database,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  requestId: string,
  changes: readonly AuditedChange[],
): Promise<void> {
  await runInOrganisation(actor.orgId, actor.userId, requestId, () =>
    db.tenant.$transaction(async (transaction) => {
      for (const change of changes) await recordAudit(transaction, actor, requestId, change);
    }),
  );
}

interface AttemptOwner {
  id: string;
  membershipOrgIds: readonly string[];
}

/**
 * Settles a failed attempt (locking the account at the limit) and audits it,
 * with IDs only, in every organisation where the person is an active member,
 * so each owner can see attacks on their staff's accounts.
 */
async function recordFailedAttempt(
  db: Database,
  owner: AttemptOwner,
  context: AuthContext,
): Promise<void> {
  const lockedNow = await settleFailedAttempt(db.global, owner.id, context.now);
  const failed: AuditedChange = {
    action: 'auth.sign_in_failed',
    resourceType: 'user',
    resourceId: owner.id,
  };
  const changes = lockedNow ? [failed, { ...failed, action: 'auth.locked' }] : [failed];
  const memberships = await findActiveMemberships(
    db,
    owner.id,
    owner.membershipOrgIds,
    context.requestId,
  );
  for (const membership of memberships) {
    // One write per organisation, in sequence: each runs in its own tenant context.
    await auditInOrganisation(
      db,
      { userId: owner.id, orgId: membership.orgId },
      context.requestId,
      changes,
    );
  }
}

/**
 * Checks the password and starts a session that still needs two-factor.
 *
 * @param db - Both database clients
 * @param body - Email and password, already validated
 * @param context - The time and the request ID
 * @returns What the person does next, and the token for the cookie
 * @throws AppError unauthenticated with one message for an unknown email,
 *   a wrong password, a locked account, or no active membership
 */
export async function signIn(
  db: Database,
  body: SignInBody,
  context: AuthContext,
): Promise<SignInResult & IssuedSessionToken> {
  const user = await db.global.user.findUnique({
    where: { email: body.email },
    select: { id: true, passwordHash: true, totpEnabledAt: true, membershipOrgIds: true },
  });
  if (!user?.passwordHash || !(await claimAttempt(db.global, user.id, context.now))) {
    if (user) await recordFailedAttempt(db, user, context);
    // The same work as a real check, so the response time does not say which case this was.
    await spendPasswordCheckTime(body.password);
    throw wrongCredentials();
  }
  if (!(await verifyPassword(body.password, user.passwordHash))) {
    await recordFailedAttempt(db, user, context);
    throw wrongCredentials();
  }
  await releaseAttempt(db.global, user.id);

  const memberships = await findActiveMemberships(
    db,
    user.id,
    user.membershipOrgIds,
    context.requestId,
  );
  const newest = memberships[0];
  if (!newest) throw wrongCredentials();

  const session = await startPendingSession(
    db.global,
    { userId: user.id, activeOrgId: newest.orgId },
    context.now,
  );
  return { ...session, next: user.totpEnabledAt ? 'two_factor' : 'enrol_two_factor' };
}

async function requirePendingSession(
  globalDb: GlobalDb,
  token: string | undefined,
  now: Date,
): Promise<StoredSession> {
  const session = await findUsableSession(globalDb, token, now);
  if (!session || session.twoFactorVerifiedAt) throw signInFirst();
  return session;
}

/**
 * Stores the step of an accepted code and clears the failure count, but only
 * if no other request has used this step or a later one in the meantime.
 *
 * @returns false when the step was already used, which means a replayed code
 */
async function claimTotpStep(
  globalDb: GlobalDb,
  session: StoredSession,
  step: number,
  enableAt: Date | null,
): Promise<boolean> {
  // Enabling also requires the secret to still be this session's, in the same
  // update, so a secret swapped in after the check is never turned on.
  const enabling = enableAt
    ? {
        where: { totpEnabledAt: { isSet: false }, totpEnrolmentSessionId: session.id },
        data: { totpEnabledAt: enableAt, totpEnrolmentSessionId: null },
      }
    : { where: {}, data: {} };
  const claimed = await globalDb.user.updateMany({
    where: {
      id: session.userId,
      OR: [
        { lastTotpStep: { isSet: false } },
        { lastTotpStep: null },
        { lastTotpStep: { lt: step } },
      ],
      ...enabling.where,
    },
    data: {
      lastTotpStep: step,
      failedSignInCount: 0,
      lockedUntil: null,
      ...enabling.data,
    },
  });
  return claimed.count === 1;
}

interface TotpCheck {
  session: StoredSession;
  code: string;
  enrolling: boolean;
}

async function checkCode(db: Database, check: TotpCheck, context: TwoFactorContext): Promise<void> {
  const { session, code, enrolling } = check;
  const user = await db.global.user.findUnique({
    where: { id: session.userId },
    select: {
      totpSecretEncrypted: true,
      totpEnrolmentSessionId: true,
      totpEnabledAt: true,
      lastTotpStep: true,
      membershipOrgIds: true,
    },
  });
  if (!user) throw signInFirst();
  const enabled = user.totpEnabledAt !== null;
  if (enrolling && enabled) throw new AppError('conflict', 'Two-factor is already set up');
  if (!enrolling && !enabled) throw new AppError('conflict', 'Set up two-factor first');
  if (!user.totpSecretEncrypted) throw new AppError('conflict', START_ENROLMENT_FIRST);
  if (enrolling && user.totpEnrolmentSessionId !== session.id) {
    // Someone else with the password started setup over this one. The owner
    // needs to see that, even if the other sign-in later confirms normally.
    await auditInOrganisation(
      db,
      { userId: session.userId, orgId: session.activeOrgId },
      context.requestId,
      [
        {
          action: 'auth.two_factor_enrol_replaced',
          resourceType: 'user',
          resourceId: session.userId,
        },
      ],
    );
    throw new AppError('conflict', ENROLMENT_REPLACED);
  }

  const owner = { id: session.userId, membershipOrgIds: user.membershipOrgIds };
  if (!(await claimAttempt(db.global, session.userId, context.now))) {
    await recordFailedAttempt(db, owner, context);
    throw wrongCode();
  }
  const secret = decryptSecret(context.encryptionKey, user.totpSecretEncrypted, session.userId);
  const step = verifyTotp(secret, code, context.now, user.lastTotpStep);
  // A correct code clears the failure count and any lock in the same update.
  const accepted =
    step !== null &&
    (await claimTotpStep(db.global, session, step, enrolling ? context.now : null));
  if (!accepted) {
    await recordFailedAttempt(db, owner, context);
    throw wrongCode();
  }
}

async function finishSignIn(
  db: Database,
  session: StoredSession,
  context: AuthContext,
  changes: readonly AuditedChange[],
): Promise<IssuedSessionToken> {
  // The token is replaced before the audit write. If that write fails, the
  // browser never receives the new token, so the verified session is unusable.
  const issued = await completeTwoFactor(db.global, session.id, context.now);
  await auditInOrganisation(
    db,
    { userId: session.userId, orgId: session.activeOrgId },
    context.requestId,
    changes,
  );
  return issued;
}

const signInAudit = (userId: string): AuditedChange => ({
  action: 'auth.sign_in',
  resourceType: 'user',
  resourceId: userId,
});

/**
 * Checks the code from the person's authenticator app and completes sign-in.
 *
 * @param token - The pending session token from the cookie
 * @param code - Six digits
 * @returns A new token for the cookie; the old one stops working
 * @throws AppError unauthenticated for a missing or finished session, a wrong
 *   or replayed code, or a locked account; conflict when two-factor is not set up
 */
export async function verifyTwoFactor(
  db: Database,
  token: string | undefined,
  code: string,
  context: TwoFactorContext,
): Promise<IssuedSessionToken> {
  const session = await requirePendingSession(db.global, token, context.now);
  await checkCode(db, { session, code, enrolling: false }, context);
  return finishSignIn(db, session, context, [signInAudit(session.userId)]);
}

/**
 * Creates a new TOTP secret for a person who has none yet. Each pending
 * session may do this once, so whoever holds a pending session cannot swap
 * the secret behind the person's back: starting over needs the password again.
 *
 * @returns The secret in base32 and the otpauth link, shown once for the QR code
 * @throws AppError unauthenticated without a pending session; conflict when
 *   setup already started in this session or two-factor is already set up
 */
export async function startTwoFactorEnrolment(
  db: Database,
  token: string | undefined,
  context: TwoFactorContext,
): Promise<{ secret: string; otpauthUri: string }> {
  const session = await requirePendingSession(db.global, token, context.now);
  const started = await db.global.session.updateMany({
    where: {
      id: session.id,
      OR: [{ enrolmentStartedAt: { isSet: false } }, { enrolmentStartedAt: null }],
    },
    data: { enrolmentStartedAt: context.now },
  });
  if (started.count !== 1) throw new AppError('conflict', ENROLMENT_ALREADY_STARTED);
  const secret = createTotpSecret();
  const stored = await db.global.user.updateMany({
    where: { id: session.userId, totpEnabledAt: { isSet: false } },
    data: {
      totpSecretEncrypted: encryptSecret(context.encryptionKey, secret, session.userId),
      totpEnrolmentSessionId: session.id,
    },
  });
  if (stored.count !== 1) throw new AppError('conflict', 'Two-factor is already set up');
  return { secret: base32Encode(secret), otpauthUri: buildOtpauthUri(secret) };
}

/**
 * Setup must have started in this session, within the window. checkCode then
 * checks the stored secret is still the one this session created.
 */
function requireOpenEnrolment(session: StoredSession, now: Date): void {
  const started = session.enrolmentStartedAt;
  if (!started) throw new AppError('conflict', START_ENROLMENT_FIRST);
  if (now.getTime() - started.getTime() >= ENROLMENT_WINDOW_MS) {
    throw new AppError('conflict', ENROLMENT_EXPIRED);
  }
}

/**
 * Confirms the authenticator app works by checking one code, turns two-factor
 * on, and completes sign-in.
 *
 * @returns A new token for the cookie
 * @throws AppError as verifyTwoFactor; conflict when enrolment was not started
 */
export async function confirmTwoFactorEnrolment(
  db: Database,
  token: string | undefined,
  code: string,
  context: TwoFactorContext,
): Promise<IssuedSessionToken> {
  const session = await requirePendingSession(db.global, token, context.now);
  requireOpenEnrolment(session, context.now);
  await checkCode(db, { session, code, enrolling: true }, context);
  return finishSignIn(db, session, context, [
    { action: 'auth.two_factor_enrol', resourceType: 'user', resourceId: session.userId },
    signInAudit(session.userId),
  ]);
}

/**
 * Ends the session on this browser. Safe to call with no session.
 *
 * @param token - The token from the cookie, if any
 */
export async function signOut(
  db: Database,
  token: string | undefined,
  context: AuthContext,
): Promise<void> {
  const session = await findUsableSession(db.global, token, context.now);
  if (!session) return;
  await db.global.session.update({
    where: { id: session.id },
    data: { revokedAt: context.now },
    select: { id: true },
  });
  if (!session.twoFactorVerifiedAt) return;
  if (session.supportAccessRequestId && session.platformStaffId) {
    await recordSupportSessionEvent(
      db,
      {
        orgId: session.activeOrgId,
        supportAccessRequestId: session.supportAccessRequestId,
        platformStaffId: session.platformStaffId,
        action: SUPPORT_SESSION_SIGN_OUT_ACTION,
      },
      context.requestId,
    );
    return;
  }
  await auditInOrganisation(
    db,
    { userId: session.userId, orgId: session.activeOrgId },
    context.requestId,
    [{ action: 'auth.sign_out', resourceType: 'user', resourceId: session.userId }],
  );
}

/**
 * A support session as the web app shows it: Admissions OS support, this one
 * organisation, and when access ends, so the app can say so.
 */
async function describeSupportSession(db: Database, actor: SupportSessionActor): Promise<Session> {
  const organisation = await db.global.organisation.findUnique({
    where: { id: actor.orgId },
    select: { id: true, name: true, status: true },
  });
  if (!organisation) throw signInFirst();
  const summary = { id: organisation.id, name: organisation.name };
  return {
    // No email: the session belongs to no person the organisation knows.
    user: { id: actor.userId, name: SUPPORT_DISPLAY_NAME, email: '' },
    organisation: summary,
    organisationStatus: organisation.status,
    role: actor.role,
    organisations: [summary],
    support: { accessEndsAt: actor.accessEndsAt.toISOString() },
  };
}

/**
 * Who is signed in, where, and where else they can work.
 *
 * @param actor - From the session resolver
 * @returns The session as the web app shows it
 */
export async function describeSession(
  db: Database,
  actor: StaffSessionActor,
  requestId: string,
): Promise<Session> {
  if (actor.kind === 'support') return describeSupportSession(db, actor);
  const user = await db.global.user.findUnique({
    where: { id: actor.userId },
    select: { id: true, email: true, membershipOrgIds: true },
  });
  if (!user) throw signInFirst();
  const memberships = await findActiveMemberships(db, user.id, user.membershipOrgIds, requestId);
  const organisations = await db.global.organisation.findMany({
    where: { id: { in: memberships.map((membership) => membership.orgId) } },
    select: { id: true, name: true, status: true },
    orderBy: { name: 'asc' },
  });
  const current = organisations.find((organisation) => organisation.id === actor.orgId);
  const membership = memberships.find((candidate) => candidate.orgId === actor.orgId);
  if (!current || !membership) throw signInFirst();
  const summary = ({ id, name }: { id: string; name: string }) => ({ id, name });
  return {
    user: { id: user.id, name: membership.displayName, email: user.email },
    organisation: summary(current),
    organisationStatus: current.status,
    role: actor.role,
    organisations: organisations.map(summary),
  };
}

/**
 * Moves the current session to another organisation the person is an active member of.
 *
 * @param token - The current session token, from the cookie
 * @param organisationId - The organisation to switch to
 * @returns The organisation now active
 * @throws AppError not_found when the person has no active membership there
 */
export async function switchOrganisation(
  db: Database,
  actor: Actor,
  token: string | undefined,
  organisationId: string,
  context: AuthContext,
): Promise<{ organisation: { id: string; name: string } }> {
  const membership = await findActiveMembership(
    db,
    organisationId,
    actor.userId,
    context.requestId,
  );
  const organisation = membership
    ? await db.global.organisation.findUnique({
        where: { id: organisationId },
        select: { id: true, name: true },
      })
    : null;
  if (!organisation) throw notFound('Organisation');

  const session = await findUsableSession(db.global, token, context.now);
  if (!session) throw signInFirst();
  await db.global.session.update({
    where: { id: session.id },
    data: { activeOrgId: organisation.id },
    select: { id: true },
  });
  // The route audits in the organisation left; this records the arrival.
  await auditInOrganisation(
    db,
    { userId: actor.userId, orgId: organisation.id },
    context.requestId,
    [
      {
        action: 'auth.switch_organisation',
        resourceType: 'organisation',
        resourceId: organisation.id,
      },
    ],
  );
  return { organisation };
}

interface InviteAcceptance {
  membershipId: string;
  userId: string;
  storedHash: string;
}

/**
 * Counts one failed try on an invite, in one conditional update, so parallel
 * failures cannot pass the cap. The update names the stored secret, so a try
 * read before the invite was sent again never counts against the new secret.
 *
 * @returns true when this failure is under the cap and must be audited
 */
async function countInviteFailure(
  db: Database,
  membershipId: string,
  storedHash: string,
): Promise<boolean> {
  const counted = await db.tenant.membership.updateMany({
    where: {
      id: membershipId,
      status: 'invited',
      inviteTokenHash: storedHash,
      inviteFailedAttemptCount: { lt: MAX_AUDITED_INVITE_FAILURES },
    },
    data: { inviteFailedAttemptCount: { increment: 1 } },
  });
  return counted.count === 1;
}

/** Who tried an invite, and where it was sent from. */
interface InviteTry {
  orgId: string;
  /** The signed-in person, or UNKNOWN_PERSON outside a session. */
  triedBy: string;
}

/**
 * Refuses a failed try. It is audited in the inviting organisation only while
 * the invite's audited failures are under the cap, so nobody can fill the log.
 */
async function refuseInviteTry(
  db: Database,
  membershipId: string,
  storedHash: string,
  attempt: InviteTry,
  requestId: string,
): Promise<never> {
  if (await countInviteFailure(db, membershipId, storedHash)) {
    await auditInOrganisation(db, { userId: attempt.triedBy, orgId: attempt.orgId }, requestId, [
      { action: 'member.invite_failed', resourceType: 'member', resourceId: membershipId },
    ]);
  }
  throw invalidInvite();
}

/**
 * Finds the open invite a token names and checks its secret. The correct
 * secret, brought by the right person, always works until the invite expires
 * or is sent again: failed tries never block it. The secret is 32 random
 * bytes and tries are rate limited per address, so a try limit would protect
 * nothing and would only let a holder of the two IDs block the invite.
 * A wrong secret, or the right one brought by the wrong signed-in person, is
 * refused and counted. The invited person's sign-in attempts are never
 * touched: the inviting organisation holds the invite, so charging the person
 * would let it lock out another consultancy's staff.
 *
 * @param expectedUserId - When accepting inside a session: the person signed in
 * @throws AppError not_found with one message for every refusal
 */
async function loadAcceptableInvite(
  db: Database,
  token: string,
  context: AuthContext & InviteTry,
  expectedUserId?: string,
): Promise<InviteAcceptance> {
  const { now } = context;
  const invite = parseInviteToken(token);
  if (!invite) throw invalidInvite();
  const membership = await db.tenant.membership.findUnique({
    where: { id: invite.membershipId },
    select: { id: true, userId: true, status: true, inviteTokenHash: true, inviteExpiresAt: true },
  });
  const storedHash = membership?.inviteTokenHash;
  const open =
    membership?.status === 'invited' &&
    storedHash &&
    membership.inviteExpiresAt !== null &&
    membership.inviteExpiresAt.getTime() > now.getTime();
  if (!open) throw invalidInvite();

  const secretMatches = tokenHashesMatch(storedHash, hashToken(invite.secret));
  const rightPerson = expectedUserId === undefined || expectedUserId === membership.userId;
  if (!secretMatches || !rightPerson) {
    return refuseInviteTry(db, membership.id, storedHash, context, context.requestId);
  }
  return { membershipId: membership.id, userId: membership.userId, storedHash };
}

/**
 * Makes an invited membership active and audits the join, in one transaction
 * in the inviting organisation. Runs inside that organisation's context.
 *
 * @param displayName - A new person's own name; omitted to keep the inviter's
 * @param beforeCommit - Work that must succeed for the join to commit
 */
async function activateMembership(
  db: Database,
  invite: InviteAcceptance,
  orgId: string,
  requestId: string,
  options: { displayName?: string; beforeCommit?: () => Promise<void> } = {},
): Promise<void> {
  await db.tenant.$transaction(async (transaction) => {
    const activated = await transaction.membership.updateMany({
      where: { id: invite.membershipId, status: 'invited', inviteTokenHash: invite.storedHash },
      data: {
        status: 'active',
        ...(options.displayName === undefined ? {} : { displayName: options.displayName }),
        inviteTokenHash: null,
        inviteExpiresAt: null,
      },
    });
    // Someone accepted the same invite a moment earlier.
    if (activated.count !== 1) throw invalidInvite();
    await options.beforeCommit?.();
    await recordAudit(transaction, { userId: invite.userId, orgId }, requestId, {
      action: 'member.join',
      resourceType: 'member',
      resourceId: invite.membershipId,
    });
  });
}

/**
 * Whether the organisation whose invite created this person still has that
 * invite open. If so, only that invite may set the first password: another
 * organisation that invited the same email cannot claim the account first.
 */
async function firstInviteIsElsewhere(
  db: Database,
  userId: string,
  user: { createdByOrgId: string | null },
  orgId: string,
  context: AuthContext,
): Promise<boolean> {
  const creatorOrgId = user.createdByOrgId;
  if (!creatorOrgId || creatorOrgId === orgId) return false;
  const pending = await runInOrganisation(creatorOrgId, userId, context.requestId, () =>
    db.tenant.membership.findFirst({
      where: { userId, status: 'invited' },
      select: { inviteExpiresAt: true },
    }),
  );
  return (pending?.inviteExpiresAt?.getTime() ?? 0) > context.now.getTime();
}

async function newPasswordHash(password: string, checkBreached: BreachCheck): Promise<string> {
  if (await checkBreached(password)) {
    throw new AppError('invalid_input', BREACHED_PASSWORD, {
      issues: [{ path: 'body.password', message: BREACHED_PASSWORD }],
    });
  }
  return hashPassword(password);
}

/**
 * Accepts an invite for a person new to Admissions OS: activates the
 * membership with their name, sets their first password, and starts a
 * session that can only set up two-factor. A person who
 * already has a password is sent to sign in and accept from that session;
 * this route never takes or checks an existing password.
 *
 * @param body - Token, name and password, already validated
 * @param context - The time, request ID and breach check
 * @returns What the person does next, and for a new person the token for the cookie
 * @throws AppError not_found with one message for any invalid, used, expired
 *   or locked invite; invalid_input for a breached password
 */
export async function acceptInvite(
  db: Database,
  body: AcceptInviteBody,
  context: AuthContext & { checkPasswordBreached: BreachCheck },
): Promise<AcceptInviteResult & { session?: IssuedSessionToken }> {
  const orgId = parseInviteToken(body.token)?.orgId;
  if (!orgId) throw invalidInvite();

  return runInOrganisation(orgId, UNKNOWN_PERSON, context.requestId, async () => {
    const invite = await loadAcceptableInvite(db, body.token, {
      ...context,
      orgId,
      triedBy: UNKNOWN_PERSON,
    });
    const user = await db.global.user.findUnique({
      where: { id: invite.userId },
      select: { passwordHash: true, createdByOrgId: true },
    });
    if (!user) throw invalidInvite();
    if (user.passwordHash) return { next: 'sign_in_to_accept' as const };
    if (await firstInviteIsElsewhere(db, invite.userId, user, orgId, context)) {
      throw invalidInvite();
    }

    const passwordHash = await newPasswordHash(body.password, context.checkPasswordBreached);
    await activateMembership(db, invite, orgId, context.requestId, {
      displayName: body.name,
      // Users are global, so this write is not in the transaction. It runs
      // before the commit: if it fails, the membership stays invited.
      beforeCommit: async () => {
        await db.global.user.update({
          where: { id: invite.userId },
          data: { passwordHash },
          select: { id: true },
        });
      },
    });
    // The link holder sets up two-factor now, in the same step, so the
    // account is never left with a password and no second factor.
    const session = await startPendingSession(
      db.global,
      { userId: invite.userId, activeOrgId: orgId },
      context.now,
    );
    return { next: 'enrol_two_factor' as const, session };
  });
}

/**
 * Accepts an invite for the person signed in on this browser. They proved who
 * they are with their password and two-factor code; the invite must be theirs.
 *
 * @param sessionToken - From the cookie; the session must have finished two-factor
 * @param inviteToken - From the invite link
 * @returns The organisation joined, so the web app can offer to switch to it
 * @throws AppError unauthenticated without a verified session; not_found with
 *   one message for any invalid invite or an invite for someone else
 */
export async function acceptInviteAsCurrentUser(
  db: Database,
  sessionToken: string | undefined,
  inviteToken: string,
  context: AuthContext,
): Promise<{ organisation: { id: string; name: string } }> {
  const session = await findUsableSession(db.global, sessionToken, context.now);
  // A support session is nobody's account: it can never join an organisation.
  if (!session?.twoFactorVerifiedAt || session.supportAccessRequestId) throw signInFirst();
  const orgId = parseInviteToken(inviteToken)?.orgId;
  if (!orgId) throw invalidInvite();

  await runInOrganisation(orgId, session.userId, context.requestId, async () => {
    const invite = await loadAcceptableInvite(
      db,
      inviteToken,
      // A refusal is audited against the person signed in, who may not be the one invited.
      { ...context, orgId, triedBy: session.userId },
      session.userId,
    );
    await activateMembership(db, invite, orgId, context.requestId);
  });
  const organisation = await db.global.organisation.findUnique({
    where: { id: orgId },
    select: { id: true, name: true },
  });
  if (!organisation) throw invalidInvite();
  return { organisation };
}

export interface StaffAuthDependencies {
  db: Database;
  clock: Clock;
  encryptionKey: Buffer;
  checkPasswordBreached: BreachCheck;
}

/**
 * Staff sign-in for the route layer. This is the only code outside
 * platform/db that holds the full global client: routes get these functions
 * and never a client that can read a session or a credential.
 *
 * @param dependencies - Database, clock, TOTP encryption key and breach check
 * @returns The sign-in operations, each taking the request ID last
 */
export function createStaffAuth(dependencies: StaffAuthDependencies) {
  const { db, clock, encryptionKey, checkPasswordBreached } = dependencies;
  const context = (requestId: string) => ({ now: clock(), requestId });
  const twoFactor = (requestId: string) => ({ ...context(requestId), encryptionKey });
  return {
    signIn: (body: SignInBody, requestId: string) => signIn(db, body, context(requestId)),
    verifyTwoFactor: (token: string | undefined, code: string, requestId: string) =>
      verifyTwoFactor(db, token, code, twoFactor(requestId)),
    startTwoFactorEnrolment: (token: string | undefined, requestId: string) =>
      startTwoFactorEnrolment(db, token, twoFactor(requestId)),
    confirmTwoFactorEnrolment: (token: string | undefined, code: string, requestId: string) =>
      confirmTwoFactorEnrolment(db, token, code, twoFactor(requestId)),
    signOut: (token: string | undefined, requestId: string) =>
      signOut(db, token, context(requestId)),
    describeSession: (actor: StaffSessionActor, requestId: string) =>
      describeSession(db, actor, requestId),
    switchOrganisation: (
      actor: Actor,
      token: string | undefined,
      organisationId: string,
      requestId: string,
    ) => switchOrganisation(db, actor, token, organisationId, context(requestId)),
    acceptInvite: (body: AcceptInviteBody, requestId: string) =>
      acceptInvite(db, body, { ...context(requestId), checkPasswordBreached }),
    acceptInviteAsCurrentUser: (
      sessionToken: string | undefined,
      inviteToken: string,
      requestId: string,
    ) => acceptInviteAsCurrentUser(db, sessionToken, inviteToken, context(requestId)),
    /** Ends a member's sessions in one organisation, on deactivation or role change. */
    revokeMemberSessions: (userId: string, orgId: string) =>
      revokeSessionsInOrganisation(db.global, userId, orgId, clock()),
  };
}

export type StaffAuth = ReturnType<typeof createStaffAuth>;
