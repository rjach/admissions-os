import { recordAudit, studentAuditActor, type AuditedChange } from '../audit/audit';
import { MAX_AUDITED_INVITE_FAILURES } from '../auth/invite-token';
import { hashToken, tokenHashesMatch } from '../auth/tokens';
import type { StudentActor } from '../context';
import type { Database, TenantTransaction } from '../db/database';
import { AppError } from '../errors';
import {
  checkOneTimeCode,
  hashOneTimeCode,
  issueOneTimeCode,
  maskEmail,
  type CodeCheck,
} from './portal-code';
import { PortalCodeDeliveryError, type PortalCodeSender } from './portal-code-sender';
import {
  findUsablePortalSession,
  runInPortalOrganisation,
  startPortalSession,
} from './portal-session';
import { parsePortalToken } from './portal-token';

/**
 * Student portal sign-in (founder's decision, area 8): an invite link, then a
 * one-time code to the student's email; later visits use the organisation's
 * sign-in link, the email and a new code. The routes get these operations and
 * never the database client. Every lookup runs inside the organisation the
 * link names, through the tenant client.
 */

const INVALID_INVITE = 'This invite is not valid or has expired';
const WRONG_CODE = 'That code is not valid or has expired. Ask for a new code';
const TOO_MANY_CODES = 'Too many codes were sent. Try again in an hour';
const NO_SENDER = 'Sign-in codes cannot be sent yet. Ask your counsellor';

const CODE_NOT_SENT = 'We could not send your code. Try again shortly';

const invalidInvite = () => new AppError('not_found', INVALID_INVITE);
const wrongCode = () => new AppError('unauthenticated', WRONG_CODE);

const ACCOUNT_RESOURCE = 'portal_account';
const STUDENT_RESOURCE = 'student';

export interface PortalAuthDependencies {
  db: Pick<Database, 'tenant'>;
  clock: () => Date;
  /** Null when no sender is configured: every step that sends a code answers `unavailable`. */
  sendCode: PortalCodeSender | null;
  /** Production delivery: insert the encrypted email in the code-write transaction. */
  enqueueCodeInTransaction?: (
    transaction: TenantTransaction,
    message: {
      orgId: string;
      accountId: string;
      email: string;
      code: string;
      expiresAt: Date;
      previousCodeSentAt: readonly Date[];
    },
  ) => Promise<void>;
  /**
   * Set for a real sender: sign-in by email then answers without waiting for it,
   * so neither a failure nor its timing tells whether the address has an account.
   */
  deliverSignInCodeInBackground?: boolean;
  /** Told when a code could not be handed to the sender. Never given the address or code. */
  onCodeDeliveryFailure?: (error: unknown) => void;
}

export interface IssuedPortalSession {
  token: string;
  expiresAt: Date;
}

interface PortalAccountRow {
  id: string;
  studentId: string;
  email: string;
  codeSentAt: Date[];
}

const ACCOUNT_FIELDS = { id: true, studentId: true, email: true, codeSentAt: true } as const;

function accountActor(orgId: string, account: { id: string; studentId: string }): StudentActor {
  return { kind: 'student', portalAccountId: account.id, studentId: account.studentId, orgId };
}

async function audit(
  db: Pick<Database, 'tenant'>,
  student: StudentActor,
  requestId: string,
  changes: readonly AuditedChange[],
): Promise<void> {
  await db.tenant.$transaction(async (transaction) => {
    for (const change of changes) {
      await recordAudit(transaction, studentAuditActor(student), requestId, change);
    }
  });
}

function requireSender(deps: PortalAuthDependencies): PortalCodeSender | null {
  if (!deps.sendCode && !deps.enqueueCodeInTransaction) {
    throw new AppError('unavailable', NO_SENDER);
  }
  return deps.sendCode;
}

/**
 * Counts one failed try on an invite secret, up to the audit cap, bound to the
 * stored secret so a try read before a resend never counts against the new one.
 *
 * @returns true when this failure is under the cap and must be audited
 */
async function countInviteFailure(
  db: TenantTransaction,
  accountId: string,
  storedHash: string,
): Promise<boolean> {
  const counted = await db.portalAccount.updateMany({
    where: {
      id: accountId,
      status: 'invited',
      inviteTokenHash: storedHash,
      inviteFailedAttemptCount: { lt: MAX_AUDITED_INVITE_FAILURES },
    },
    data: { inviteFailedAttemptCount: { increment: 1 } },
  });
  return counted.count === 1;
}

interface OpenInvite extends PortalAccountRow {
  orgId: string;
  storedHash: string;
}

/**
 * The open invite a token names, with its secret checked in constant time.
 * A wrong secret is refused and audited up to the cap; it never blocks the
 * right secret (the secret is 32 random bytes and tries are rate limited per
 * address, as for staff invites). Call inside the token's organisation.
 *
 * @throws AppError not_found with one message for every refusal
 */
async function loadOpenInvite(
  deps: PortalAuthDependencies,
  orgId: string,
  token: { recordId: string; secret: string },
  requestId: string,
): Promise<OpenInvite> {
  const now = deps.clock();
  const account = await deps.db.tenant.portalAccount.findUnique({
    where: { id: token.recordId },
    select: { ...ACCOUNT_FIELDS, status: true, inviteTokenHash: true, inviteExpiresAt: true },
  });
  const storedHash = account?.inviteTokenHash;
  const open =
    account?.status === 'invited' &&
    storedHash &&
    account.inviteExpiresAt !== null &&
    account.inviteExpiresAt.getTime() > now.getTime();
  if (!open) throw invalidInvite();
  if (!tokenHashesMatch(storedHash, hashToken(token.secret))) {
    if (await countInviteFailure(deps.db.tenant, account.id, storedHash)) {
      await audit(deps.db, accountActor(orgId, account), requestId, [
        { action: 'portal.invite_failed', resourceType: ACCOUNT_RESOURCE, resourceId: account.id },
      ]);
    }
    throw invalidInvite();
  }
  return {
    id: account.id,
    studentId: account.studentId,
    email: account.email,
    codeSentAt: account.codeSentAt,
    orgId,
    storedHash,
  };
}

/**
 * Refuses a code that was not accepted, auditing it. At most five per code,
 * and at most five codes an hour per account, so the log cannot be filled.
 */
async function refuseCode(
  deps: PortalAuthDependencies,
  student: StudentActor,
  check: Exclude<CodeCheck, 'accepted'>,
  requestId: string,
): Promise<never> {
  if (check !== 'no_code') {
    const failed = {
      action: 'portal.code_failed',
      resourceType: ACCOUNT_RESOURCE,
      resourceId: student.portalAccountId,
    };
    const changes =
      check === 'exhausted' ? [failed, { ...failed, action: 'portal.code_exhausted' }] : [failed];
    await audit(deps.db, student, requestId, changes);
  }
  throw wrongCode();
}

async function sendNewCode(
  deps: PortalAuthDependencies,
  sender: PortalCodeSender | null,
  orgId: string,
  account: PortalAccountRow,
): Promise<{ expiresAt: Date } | null> {
  const enqueue = deps.enqueueCodeInTransaction;
  const issued = enqueue
    ? await deps.db.tenant.$transaction(async (transaction) => {
        const next = await issueOneTimeCode(transaction, account, deps.clock());
        if (!next) return null;
        await enqueue(transaction, {
          orgId,
          accountId: account.id,
          email: account.email,
          code: next.code,
          expiresAt: next.expiresAt,
          previousCodeSentAt: account.codeSentAt,
        });
        return next;
      })
    : await issueOneTimeCode(deps.db.tenant, account, deps.clock());
  if (!issued) return null;
  if (deps.enqueueCodeInTransaction) return { expiresAt: issued.expiresAt };
  if (!sender) throw new AppError('unavailable', NO_SENDER);
  try {
    await sender.send({
      orgId,
      accountId: account.id,
      email: account.email,
      code: issued.code,
      expiresAt: issued.expiresAt,
    });
  } catch (error) {
    if (error instanceof PortalCodeDeliveryError && error.definite) {
      // Only undo a definitively rejected send. A timed-out request may have reached the inbox.
      // The hash and expiry guard protects a newer code issued in another request.
      await deps.db.tenant.portalAccount.updateMany({
        where: {
          id: account.id,
          codeHash: hashOneTimeCode(account.id, issued.code),
          codeExpiresAt: issued.expiresAt,
        },
        data: {
          codeHash: null,
          codeExpiresAt: null,
          codeAttemptCount: 0,
          codeSentAt: account.codeSentAt,
        },
      });
    }
    throw error;
  }
  return { expiresAt: issued.expiresAt };
}

/**
 * Opening an invite link: checks the token and sends a code to the account's email.
 *
 * @param token - From the invite link, untrusted
 * @returns The masked address and when the code expires
 * @throws AppError unavailable with no sender; not_found for any invalid invite;
 *   rate_limited when the account has had its share of codes this hour
 */
export async function startPortalInvite(
  deps: PortalAuthDependencies,
  token: string,
  requestId: string,
): Promise<{ maskedEmail: string; expiresAt: Date }> {
  const sender = requireSender(deps);
  const parsed = parsePortalToken(token);
  if (!parsed) throw invalidInvite();
  return runInPortalOrganisation(parsed.orgId, requestId, async () => {
    const invite = await loadOpenInvite(deps, parsed.orgId, parsed, requestId);
    const sent = await sendNewCode(deps, sender, parsed.orgId, invite).catch((error: unknown) => {
      if (!(error instanceof PortalCodeDeliveryError)) throw error;
      deps.onCodeDeliveryFailure?.(error);
      throw new AppError('unavailable', CODE_NOT_SENT);
    });
    if (!sent) throw new AppError('rate_limited', TOO_MANY_CODES);
    return { maskedEmail: maskEmail(invite.email), expiresAt: sent.expiresAt };
  });
}

/**
 * Entering the code from an invite: proves the email, makes the account
 * active, ends the invite and starts a session, with `portal.invite_accept`
 * audited in the same transaction.
 *
 * @returns The cookie value and its expiry
 * @throws AppError not_found for any invalid invite; unauthenticated for a wrong,
 *   expired, used or exhausted code
 */
export async function verifyPortalInvite(
  deps: PortalAuthDependencies,
  body: { token: string; code: string },
  requestId: string,
): Promise<IssuedPortalSession> {
  const parsed = parsePortalToken(body.token);
  if (!parsed) throw invalidInvite();
  return runInPortalOrganisation(parsed.orgId, requestId, async () => {
    const invite = await loadOpenInvite(deps, parsed.orgId, parsed, requestId);
    const student = accountActor(parsed.orgId, invite);
    const now = deps.clock();
    const check = await checkOneTimeCode(deps.db.tenant, invite.id, body.code, now);
    if (check !== 'accepted') return refuseCode(deps, student, check, requestId);

    return deps.db.tenant.$transaction(async (transaction) => {
      const activated = await transaction.portalAccount.updateMany({
        where: { id: invite.id, status: 'invited', inviteTokenHash: invite.storedHash },
        data: {
          status: 'active',
          inviteTokenHash: null,
          inviteExpiresAt: null,
          inviteFailedAttemptCount: 0,
          lastSignInAt: now,
        },
      });
      // Accepted a moment earlier from another tab, or sent again meanwhile.
      if (activated.count !== 1) throw invalidInvite();
      const session = await startPortalSession(
        transaction,
        { orgId: parsed.orgId, accountId: invite.id, studentId: invite.studentId },
        now,
      );
      await recordAudit(transaction, studentAuditActor(student), requestId, {
        action: 'portal.invite_accept',
        resourceType: STUDENT_RESOURCE,
        resourceId: invite.studentId,
      });
      return session;
    });
  });
}

async function findActiveAccount(
  deps: PortalAuthDependencies,
  email: string,
): Promise<PortalAccountRow | null> {
  return deps.db.tenant.portalAccount.findFirst({
    where: { email, status: 'active' },
    select: ACCOUNT_FIELDS,
  });
}

/**
 * Asking for a sign-in code. Sends one when an active account has this email
 * in this organisation, and answers the same either way, so nobody can learn
 * which emails have accounts. Over the hourly cap, nothing is sent, silently.
 *
 * @param organisationId - From the sign-in link: where to look, nothing more
 * @throws AppError unavailable with no sender
 */
export async function startPortalSignIn(
  deps: PortalAuthDependencies,
  body: { organisationId: string; email: string },
  requestId: string,
): Promise<void> {
  const sender = requireSender(deps);
  await runInPortalOrganisation(body.organisationId, requestId, async () => {
    const account = await findActiveAccount(deps, body.email);
    if (!account) return;
    const delivery = sendNewCode(deps, sender, body.organisationId, account).catch(
      (error: unknown) => deps.onCodeDeliveryFailure?.(error),
    );
    if (!deps.deliverSignInCodeInBackground) await delivery;
  });
}

/**
 * Entering a sign-in code. Starts a session with `portal.sign_in` audited.
 *
 * @returns The cookie value and its expiry
 * @throws AppError unauthenticated, with one message, for an unknown email or any
 *   wrong, expired, used or exhausted code
 */
export async function verifyPortalSignIn(
  deps: PortalAuthDependencies,
  body: { organisationId: string; email: string; code: string },
  requestId: string,
): Promise<IssuedPortalSession> {
  const orgId = body.organisationId;
  return runInPortalOrganisation(orgId, requestId, async () => {
    const account = await findActiveAccount(deps, body.email);
    if (!account) throw wrongCode();
    const student = accountActor(orgId, account);
    const now = deps.clock();
    const check = await checkOneTimeCode(deps.db.tenant, account.id, body.code, now);
    if (check !== 'accepted') return refuseCode(deps, student, check, requestId);

    return deps.db.tenant.$transaction(async (transaction) => {
      // Disabled between the lookup and now: no session.
      const signedIn = await transaction.portalAccount.updateMany({
        where: { id: account.id, status: 'active' },
        data: { lastSignInAt: now },
      });
      if (signedIn.count !== 1) throw wrongCode();
      const session = await startPortalSession(
        transaction,
        { orgId, accountId: account.id, studentId: account.studentId },
        now,
      );
      await recordAudit(transaction, studentAuditActor(student), requestId, {
        action: 'portal.sign_in',
        resourceType: ACCOUNT_RESOURCE,
        resourceId: account.id,
      });
      return session;
    });
  });
}

/**
 * Ends the session a cookie names, if it is still usable. Answers the same
 * when there is none, so signing out twice is harmless.
 */
export async function signOutOfPortal(
  deps: PortalAuthDependencies,
  cookieValue: string | undefined,
  requestId: string,
): Promise<void> {
  const parsed = parsePortalToken(cookieValue);
  if (!parsed) return;
  await runInPortalOrganisation(parsed.orgId, requestId, async () => {
    const now = deps.clock();
    const session = await findUsablePortalSession(deps.db.tenant, cookieValue, now);
    if (!session) return;
    const student = accountActor(parsed.orgId, {
      id: session.portalAccountId,
      studentId: session.studentId,
    });
    await deps.db.tenant.$transaction(async (transaction) => {
      await transaction.portalSession.update({
        where: { id: session.id },
        data: { revokedAt: now },
        select: { id: true },
      });
      await recordAudit(transaction, studentAuditActor(student), requestId, {
        action: 'portal.sign_out',
        resourceType: ACCOUNT_RESOURCE,
        resourceId: session.portalAccountId,
      });
    });
  });
}

/** The portal sign-in operations, bound to their dependencies, for the portal module's routes. */
export function createPortalAuth(deps: PortalAuthDependencies) {
  return {
    startInvite: (token: string, requestId: string) => startPortalInvite(deps, token, requestId),
    verifyInvite: (body: { token: string; code: string }, requestId: string) =>
      verifyPortalInvite(deps, body, requestId),
    startSignIn: (body: { organisationId: string; email: string }, requestId: string) =>
      startPortalSignIn(deps, body, requestId),
    verifySignIn: (
      body: { organisationId: string; email: string; code: string },
      requestId: string,
    ) => verifyPortalSignIn(deps, body, requestId),
    signOut: (cookieValue: string | undefined, requestId: string) =>
      signOutOfPortal(deps, cookieValue, requestId),
  };
}

export type PortalAuth = ReturnType<typeof createPortalAuth>;
