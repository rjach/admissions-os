import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { formatInviteToken, MAX_AUDITED_INVITE_FAILURES } from '../../platform/auth/invite-token';
import { hashPassword } from '../../platform/auth/password';
import { encryptSecret } from '../../platform/auth/secret-box';
import { SESSION_COOKIE_NAME } from '../../platform/auth/session-cookie';
import { createToken, hashToken } from '../../platform/auth/tokens';
import { createTotpSecret, totpAt, totpStepAt } from '../../platform/auth/totp';
import type { Actor } from '../../platform/context';
import { appWith, auditedActions, fakeDatabase, FROM_WEB_APP } from '../../test/fake-app';
import { supportSessionActor } from '../../test/session-actor';
import { AppError } from '../../platform/errors';
import { SYNTHETIC } from '../../test/synthetic';
import { createStaffAuth } from '../../platform/auth/staff-auth';
import { createSupportSessions } from '../../platform/auth/support-session';
import { authRoutes } from './auth.routes';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from '../../platform/auth/lockout';
import { ENROLMENT_WINDOW_MS, PENDING_SESSION_LIFETIME_MS } from '../../platform/auth/session';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_ORG = 'eeeeeeeeeeeeeeeeeeeeeeee';
const USER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const SESSION = 'cccccccccccccccccccccccc';
const MEMBER = 'dddddddddddddddddddddddd';
const NOW = new Date('2026-12-06T10:00:00Z');
// Who tried an invite from outside a session: nobody the system knows.
const UNKNOWN_PERSON = '000000000000000000000000';
const PASSWORD = 'synthetic-password-000';
const SESSION_TOKEN = 'synthetic-session-token';
const SUPPORT_REQUEST = 'ffffffffffffffffffffffff';
const STAFF = '111111111111111111111111';
const encryptionKey = randomBytes(32);
const totpSecret = createTotpSecret();

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

function setUp(options: { breached?: boolean } = {}) {
  const fake = fakeDatabase();
  const checkPasswordBreached = vi.fn().mockResolvedValue(options.breached ?? false);
  const auth = createStaffAuth({
    db: fake.db,
    clock: () => NOW,
    encryptionKey,
    checkPasswordBreached,
  });
  const startSupportSession = vi.fn(createSupportSessions({ db: fake.db, clock: () => NOW }).start);
  const routes = authRoutes({ auth, startSupportSession });
  answerUpdates(fake);
  fake.global.session.updateMany?.mockResolvedValue({ count: 1 });
  fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
  return { ...fake, routes, checkPasswordBreached, startSupportSession };
}

const isClaim = (data: Record<string, unknown>) =>
  typeof data.failedSignInCount === 'object' &&
  data.failedSignInCount !== null &&
  'increment' in data.failedSignInCount;

/**
 * How the fake answers conditional user updates: the claim of an attempt
 * (refused when the account is locked or out of attempts), the claim of a
 * TOTP step (refused for a replay), the lock at the limit (not reached unless
 * the test says so), and anything else.
 */
function answerUpdates(
  fake: ReturnType<typeof fakeDatabase>,
  answers: { attemptClaimed?: boolean; stepClaimed?: boolean; locksNow?: boolean } = {},
) {
  fake.global.user.updateMany?.mockImplementation((args: { data: Record<string, unknown> }) => {
    if (isClaim(args.data))
      return Promise.resolve({ count: answers.attemptClaimed === false ? 0 : 1 });
    if ('lastTotpStep' in args.data) {
      return Promise.resolve({ count: answers.stepClaimed === false ? 0 : 1 });
    }
    if (args.data.lockedUntil instanceof Date) {
      return Promise.resolve({ count: answers.locksNow ? 1 : 0 });
    }
    return Promise.resolve({ count: 1 });
  });
}

const attemptClaim = expect.objectContaining({
  where: expect.objectContaining({
    id: USER,
    failedSignInCount: { lt: MAX_FAILED_ATTEMPTS },
  }) as unknown,
  data: { failedSignInCount: { increment: 1 } },
}) as unknown;

const lockAtLimit = expect.objectContaining({
  where: { id: USER, failedSignInCount: { gte: MAX_FAILED_ATTEMPTS } },
  data: { lockedUntil: new Date(NOW.getTime() + LOCKOUT_MS), failedSignInCount: 0 },
}) as unknown;

/** The count of one failed try on the invite whose secret hashes to `storedHash`. */
const inviteFailure = (storedHash: string) => ({
  where: {
    id: MEMBER,
    status: 'invited',
    inviteTokenHash: storedHash,
    inviteFailedAttemptCount: { lt: MAX_AUDITED_INVITE_FAILURES },
  },
  data: { inviteFailedAttemptCount: { increment: 1 } },
});

const isInviteFailureCount = (data: Record<string, unknown>) => {
  const count = data.inviteFailedAttemptCount;
  return typeof count === 'object' && count !== null && 'increment' in count;
};

/**
 * Every audited failure on the invite is used: counting another is refused,
 * anything else succeeds.
 */
function inviteFailuresAllAudited(fake: ReturnType<typeof fakeDatabase>) {
  fake.tenant.membership.updateMany?.mockImplementation((args: { data: Record<string, unknown> }) =>
    Promise.resolve({ count: isInviteFailureCount(args.data) ? 0 : 1 }),
  );
}

/** The organisations each audit event was written in, in order. */
function auditedOrganisations(fake: ReturnType<typeof fakeDatabase>): unknown[] {
  return (fake.tenant.auditEvent.create?.mock.calls ?? []).map((call: unknown[]) => {
    const argument = call[0] as { data: { orgId: string } };
    return argument.data.orgId;
  });
}

/** Every membership update the request made, in order. */
function membershipUpdates(fake: ReturnType<typeof fakeDatabase>): unknown[] {
  return (fake.tenant.membership.updateMany?.mock.calls ?? []).map((call: unknown[]) => call[0]);
}

/** Membership updates that would make an invite active. */
function activations(fake: ReturnType<typeof fakeDatabase>): unknown[] {
  return (fake.tenant.membership.updateMany?.mock.calls ?? []).filter((call: unknown[]) => {
    const argument = call[0] as { data: { status?: string } };
    return argument.data.status === 'active';
  });
}

function user(overrides: Record<string, unknown> = {}) {
  return {
    id: USER,
    passwordHash,
    totpEnabledAt: null,
    membershipOrgIds: [ORG],
    ...overrides,
  };
}

function storedSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION,
    userId: USER,
    activeOrgId: ORG,
    twoFactorVerifiedAt: null,
    lastSeenAt: NOW,
    expiresAt: new Date(NOW.getTime() + 60_000),
    revokedAt: null,
    ...overrides,
  };
}

const activeMembership = {
  orgId: ORG,
  displayName: SYNTHETIC.studentName,
  role: 'owner',
  branchIds: [],
  createdAt: new Date('2026-01-01'),
};

const ENROLMENT_STARTED = new Date(NOW.getTime() - 60_000);

const withSession = { ...FROM_WEB_APP, cookie: `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}` };

describe('POST /auth/sign-in', () => {
  const signIn = async (
    fake: ReturnType<typeof setUp>,
    body: unknown = { email: SYNTHETIC.email, password: PASSWORD },
  ) =>
    (await appWith(fake.routes, null, fake.db)).inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: FROM_WEB_APP,
      payload: body as Record<string, unknown>,
    });

  it('starts a session waiting for two-factor enrolment and sets only the cookie', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user());
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    fake.global.session.create?.mockResolvedValue({ id: SESSION });

    const response = await signIn(fake);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ next: 'enrol_two_factor' });
    const cookie = response.cookies.find((candidate) => candidate.name === SESSION_COOKIE_NAME);
    expect(cookie?.httpOnly).toBe(true);
    expect(response.body).not.toContain(cookie?.value ?? 'no-cookie');
    expect(fake.global.session.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: USER,
          activeOrgId: ORG,
          tokenHash: hashToken(cookie?.value ?? ''),
        }) as unknown,
      }),
    );
  });

  it('asks for a code when two-factor is already set up', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user({ totpEnabledAt: NOW }));
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    expect((await signIn(fake)).json()).toEqual({ next: 'two_factor' });
  });

  it('chooses the most recently created active membership', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user({ membershipOrgIds: [ORG, OTHER_ORG] }));
    fake.tenant.membership.findFirst
      ?.mockResolvedValueOnce(activeMembership)
      .mockResolvedValueOnce({ ...activeMembership, orgId: OTHER_ORG, createdAt: NOW });
    await signIn(fake);
    expect(fake.global.session.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ activeOrgId: OTHER_ORG }) as unknown,
      }),
    );
  });

  it.each([
    ['an unknown email', () => null, true],
    ['a person who never set a password', () => user({ passwordHash: null }), true],
    ['a locked account', () => user(), false],
  ])('gives the same refusal for %s', async (_case, found, attemptClaimed) => {
    const fake = setUp();
    answerUpdates(fake, { attemptClaimed });
    fake.global.user.findUnique?.mockResolvedValue(found());
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    const response = await signIn(fake);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: { code: 'unauthenticated', message: 'Email or password is wrong' },
    });
    expect(response.cookies).toEqual([]);
    expect(fake.global.session.create).not.toHaveBeenCalled();
  });

  it('claims the attempt before checking the password, and keeps the claim when it is wrong', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user());
    const response = await signIn(fake, { email: SYNTHETIC.email, password: 'wrong-password-000' });
    expect(response.json()).toMatchObject({ error: { message: 'Email or password is wrong' } });
    expect(fake.global.user.updateMany).toHaveBeenNthCalledWith(1, attemptClaim);
    expect(fake.global.user.updateMany).toHaveBeenLastCalledWith(lockAtLimit);
  });

  it('audits a wrong password in every organisation the person is an active member of', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user({ membershipOrgIds: [ORG, OTHER_ORG] }));
    fake.tenant.membership.findFirst
      ?.mockResolvedValueOnce(activeMembership)
      .mockResolvedValueOnce({ ...activeMembership, orgId: OTHER_ORG });
    await signIn(fake, { email: SYNTHETIC.email, password: 'wrong-password-000' });
    expect(auditedActions(fake.tenant)).toEqual(['auth.sign_in_failed', 'auth.sign_in_failed']);
    expect(auditedOrganisations(fake)).toEqual([ORG, OTHER_ORG]);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: USER,
        resourceType: 'user',
        resourceId: USER,
      }) as unknown,
    });
  });

  it('audits the lock when the attempt reaches the limit', async () => {
    const fake = setUp();
    answerUpdates(fake, { locksNow: true });
    fake.global.user.findUnique?.mockResolvedValue(user());
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    await signIn(fake, { email: SYNTHETIC.email, password: 'wrong-password-000' });
    expect(auditedActions(fake.tenant)).toEqual(['auth.sign_in_failed', 'auth.locked']);
  });

  it('audits a refused attempt on a locked account', async () => {
    const fake = setUp();
    answerUpdates(fake, { attemptClaimed: false });
    fake.global.user.findUnique?.mockResolvedValue(user());
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    await signIn(fake);
    expect(auditedActions(fake.tenant)).toEqual(['auth.sign_in_failed']);
  });

  it('audits nothing for an unknown email', async () => {
    const fake = setUp();
    await signIn(fake);
    expect(fake.tenant.auditEvent.create).not.toHaveBeenCalled();
  });

  it('gives back the claim of a correct password, without forgiving earlier failures', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user());
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    await signIn(fake);
    expect(fake.global.user.updateMany).toHaveBeenCalledWith({
      where: { id: USER, failedSignInCount: { gt: 0 } },
      data: { failedSignInCount: { decrement: 1 } },
    });
  });

  it('does not check the password when no attempt can be claimed', async () => {
    const fake = setUp();
    answerUpdates(fake, { attemptClaimed: false });
    fake.global.user.findUnique?.mockResolvedValue(user());
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    const response = await signIn(fake);
    expect(response.statusCode).toBe(401);
    expect(fake.global.user.updateMany).toHaveBeenLastCalledWith(lockAtLimit);
  });

  it('refuses a correct password with no active membership', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue(user());
    expect((await signIn(fake)).statusCode).toBe(401);
  });

  it('rejects a malformed email without echoing it', async () => {
    const fake = setUp();
    const response = await signIn(fake, { email: 'SYNTHETIC-not-an-email', password: PASSWORD });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC-not-an-email');
    expect(response.body).not.toContain(PASSWORD);
  });
});

describe('POST /auth/two-factor', () => {
  function withTwoFactor(fake: ReturnType<typeof setUp>, overrides: Record<string, unknown> = {}) {
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.findUnique?.mockResolvedValue({
      totpSecretEncrypted: encryptSecret(encryptionKey, totpSecret, USER),
      totpEnabledAt: new Date('2026-01-01'),
      lastTotpStep: null,
      membershipOrgIds: [ORG],
      ...overrides,
    });
  }

  const verify = async (
    fake: ReturnType<typeof setUp>,
    code: string,
    headers: Record<string, string> = withSession,
  ) =>
    (await appWith(fake.routes, null, fake.db)).inject({
      method: 'POST',
      url: '/api/auth/two-factor',
      headers,
      payload: { code },
    });

  it('completes sign-in, replaces the token and audits the sign-in', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    const response = await verify(fake, totpAt(totpSecret, NOW));

    expect(response.json()).toEqual({ next: 'app' });
    const cookie = response.cookies.find((candidate) => candidate.name === SESSION_COOKIE_NAME);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.value).not.toBe(SESSION_TOKEN);
    expect(fake.global.session.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: SESSION },
        data: expect.objectContaining({
          tokenHash: hashToken(cookie?.value ?? ''),
          twoFactorVerifiedAt: NOW,
        }) as unknown,
      }),
    );
    expect(auditedActions(fake.tenant)).toEqual(['auth.sign_in']);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ orgId: ORG, actorUserId: USER }) as unknown,
    });
  });

  it('stores the step it accepted, so the same code cannot be used again', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    await verify(fake, totpAt(totpSecret, NOW));
    expect(fake.global.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastTotpStep: totpStepAt(NOW),
          failedSignInCount: 0,
        }) as unknown,
      }),
    );
  });

  it('refuses a code another request used a moment earlier', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    answerUpdates(fake, { stepClaimed: false });
    const response = await verify(fake, totpAt(totpSecret, NOW));
    expect(response.statusCode).toBe(401);
    expect(fake.global.session.update).not.toHaveBeenCalled();
  });

  it('refuses a wrong code and counts it towards the lockout', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    const wrong = totpAt(totpSecret, NOW) === '000000' ? '111111' : '000000';
    const response = await verify(fake, wrong);
    expect(response.json()).toMatchObject({
      error: { code: 'unauthenticated', message: 'That code is not valid' },
    });
    expect(fake.global.user.updateMany).toHaveBeenNthCalledWith(1, attemptClaim);
    expect(fake.global.user.updateMany).toHaveBeenLastCalledWith(lockAtLimit);
  });

  it('audits a wrong code as a failed sign-in, and no sign-in', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    const wrong = totpAt(totpSecret, NOW) === '000000' ? '111111' : '000000';
    await verify(fake, wrong);
    expect(auditedActions(fake.tenant)).toEqual(['auth.sign_in_failed']);
    expect(auditedOrganisations(fake)).toEqual([ORG]);
  });

  it('refuses a correct code while the account is locked, without checking it', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    answerUpdates(fake, { attemptClaimed: false });
    expect((await verify(fake, totpAt(totpSecret, NOW))).statusCode).toBe(401);
    expect(fake.global.session.update).not.toHaveBeenCalled();
  });

  it('refuses without a session cookie', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    const response = await verify(fake, totpAt(totpSecret, NOW), FROM_WEB_APP);
    expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('refuses a session that already finished two-factor', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    fake.global.session.findUnique?.mockResolvedValue(storedSession({ twoFactorVerifiedAt: NOW }));
    expect((await verify(fake, totpAt(totpSecret, NOW))).statusCode).toBe(401);
  });

  it('asks a person without two-factor to set it up first', async () => {
    const fake = setUp();
    withTwoFactor(fake, { totpEnabledAt: null });
    expect((await verify(fake, totpAt(totpSecret, NOW))).json()).toMatchObject({
      error: { code: 'conflict' },
    });
  });

  it('rejects a code that is not six digits', async () => {
    const fake = setUp();
    withTwoFactor(fake);
    const response = await verify(fake, 'SYNTHETIC');
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('SYNTHETIC');
  });
});

describe('two-factor enrolment', () => {
  it('returns the new secret once and stores it only encrypted', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.updateMany?.mockResolvedValue({ count: 1 });
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/two-factor/enrol', headers: withSession });

    const body = response.json<{ secret: string; otpauthUri: string }>();
    expect(Object.keys(body).sort()).toEqual(['otpauthUri', 'secret']);
    expect(body.otpauthUri).toContain(`secret=${body.secret}`);
    const stored = fake.global.user.updateMany?.mock.calls[0]?.[0] as {
      data: { totpSecretEncrypted: string };
    };
    expect(stored.data.totpSecretEncrypted.startsWith('v1.')).toBe(true);
    expect(stored.data.totpSecretEncrypted).not.toContain(body.secret);
  });

  it('records which sign-in created the secret', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.updateMany?.mockResolvedValue({ count: 1 });
    await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/two-factor/enrol', headers: withSession });
    const stored = fake.global.user.updateMany?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(stored.data.totpEnrolmentSessionId).toBe(SESSION);
  });

  it('starts setup once per sign-in, recording when it started', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/two-factor/enrol', headers: withSession });
    expect(fake.global.session.updateMany).toHaveBeenCalledWith({
      where: {
        id: SESSION,
        OR: [{ enrolmentStartedAt: { isSet: false } }, { enrolmentStartedAt: null }],
      },
      data: { enrolmentStartedAt: NOW },
    });
  });

  it('will not replace the secret once setup has started, until the password is entered again', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({ enrolmentStartedAt: ENROLMENT_STARTED }),
    );
    fake.global.session.updateMany?.mockResolvedValue({ count: 0 });
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/two-factor/enrol', headers: withSession });
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        message: 'Two-factor setup has already started. Sign in again to start over',
      },
    });
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('refuses when two-factor is already set up', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.updateMany?.mockResolvedValue({ count: 0 });
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/two-factor/enrol', headers: withSession });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('turns two-factor on with a correct code and audits enrolment and sign-in', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({ enrolmentStartedAt: ENROLMENT_STARTED }),
    );
    fake.global.user.findUnique?.mockResolvedValue({
      totpSecretEncrypted: encryptSecret(encryptionKey, totpSecret, USER),
      totpEnrolmentSessionId: SESSION,
      totpEnabledAt: null,
      lastTotpStep: null,
      lockedUntil: null,
    });
    fake.global.user.updateMany?.mockResolvedValue({ count: 1 });
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({
      method: 'POST',
      url: '/api/auth/two-factor/enrol/confirm',
      headers: withSession,
      payload: { code: totpAt(totpSecret, NOW) },
    });
    expect(response.json()).toEqual({ next: 'app' });
    expect(fake.global.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ totpEnrolmentSessionId: SESSION }) as unknown,
        data: expect.objectContaining({
          totpEnabledAt: NOW,
          totpEnrolmentSessionId: null,
        }) as unknown,
      }),
    );
    expect(auditedActions(fake.tenant)).toEqual(['auth.two_factor_enrol', 'auth.sign_in']);
  });
});

describe('confirming an enrolment', () => {
  const confirm = async (fake: ReturnType<typeof setUp>) =>
    (await appWith(fake.routes, null, fake.db)).inject({
      method: 'POST',
      url: '/api/auth/two-factor/enrol/confirm',
      headers: withSession,
      payload: { code: totpAt(totpSecret, NOW) },
    });
  const userWithSecret = {
    totpSecretEncrypted: encryptSecret(encryptionKey, totpSecret, USER),
    totpEnrolmentSessionId: SESSION,
    totpEnabledAt: null,
    lastTotpStep: null,
    lockedUntil: null,
  };

  it('refuses a correct code once the setup window has passed, without checking it', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({ enrolmentStartedAt: new Date(NOW.getTime() - ENROLMENT_WINDOW_MS) }),
    );
    fake.global.user.findUnique?.mockResolvedValue(userWithSecret);
    expect((await confirm(fake)).json()).toMatchObject({
      error: {
        code: 'conflict',
        message: 'Two-factor setup has expired. Sign in again to start over',
      },
    });
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a secret when this sign-in never started setup', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.findUnique?.mockResolvedValue(userWithSecret);
    expect((await confirm(fake)).json()).toMatchObject({
      error: { code: 'conflict', message: 'Start two-factor setup first' },
    });
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('refuses, without checking the code, a secret another pending sign-in swapped in', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({ enrolmentStartedAt: ENROLMENT_STARTED }),
    );
    fake.global.user.findUnique?.mockResolvedValue({
      ...userWithSecret,
      totpEnrolmentSessionId: 'ffffffffffffffffffffffff',
    });
    expect((await confirm(fake)).json()).toMatchObject({
      error: {
        code: 'conflict',
        message:
          'Two-factor setup was started again from another sign-in. Sign in again to start over',
      },
    });
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('audits a replaced setup in the session’s active organisation', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({ enrolmentStartedAt: ENROLMENT_STARTED }),
    );
    fake.global.user.findUnique?.mockResolvedValue({
      ...userWithSecret,
      totpEnrolmentSessionId: 'ffffffffffffffffffffffff',
    });
    await confirm(fake);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG,
        actorUserId: USER,
        action: 'auth.two_factor_enrol_replaced',
        resourceType: 'user',
        resourceId: USER,
      }) as unknown,
    });
  });
});

describe('confirming an enrolment that was never started', () => {
  it('says to start setup, not that two-factor is already set up', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.findUnique?.mockResolvedValue({
      totpSecretEncrypted: null,
      totpEnabledAt: null,
      lastTotpStep: null,
      lockedUntil: null,
    });
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({
      method: 'POST',
      url: '/api/auth/two-factor/enrol/confirm',
      headers: withSession,
      payload: { code: '123456' },
    });
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', message: 'Start two-factor setup first' },
    });
  });
});

describe('POST /auth/sign-out', () => {
  it('revokes the session, clears the cookie and audits it', async () => {
    const fake = setUp();
    fake.global.session.findUnique?.mockResolvedValue(storedSession({ twoFactorVerifiedAt: NOW }));
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/sign-out', headers: withSession });
    expect(response.json()).toEqual({ next: 'sign_in' });
    expect(response.cookies[0]).toMatchObject({ name: SESSION_COOKIE_NAME, value: '' });
    expect(fake.global.session.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: SESSION }, data: { revokedAt: NOW } }),
    );
    expect(auditedActions(fake.tenant)).toEqual(['auth.sign_out']);
  });

  it('answers the same with no session', async () => {
    const fake = setUp();
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/sign-out', headers: FROM_WEB_APP });
    expect(response.json()).toEqual({ next: 'sign_in' });
  });

  it('ends a support session and audits it as support, with our staff member only in the admin log', async () => {
    const fake = setUp();
    const adminAuditCreate = vi.fn().mockResolvedValue({ id: 'admin-audit-1' });
    Object.assign(fake.db, { admin: { platformAuditEvent: { create: adminAuditCreate } } });
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({
        twoFactorVerifiedAt: NOW,
        supportAccessRequestId: SUPPORT_REQUEST,
        platformStaffId: STAFF,
      }),
    );
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'POST', url: '/api/auth/sign-out', headers: withSession });
    expect(response.json()).toEqual({ next: 'sign_in' });
    expect(fake.global.session.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: SESSION }, data: { revokedAt: NOW } }),
    );
    expect(auditedActions(fake.tenant)).toEqual(['support.session_sign_out']);
    expect(JSON.stringify(fake.tenant.auditEvent.create?.mock.calls)).not.toContain(STAFF);
    expect(adminAuditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          staffId: STAFF,
          action: 'support.session_sign_out',
          targetId: ORG,
        }) as unknown,
      }),
    );
  });
});

describe('POST /auth/support-session', () => {
  const ACCESS_ENDS_AT = new Date(NOW.getTime() + 60 * 60_000);

  const start = async (
    fake: ReturnType<typeof setUp>,
    code: unknown,
    app?: Awaited<ReturnType<typeof appWith>>,
  ) =>
    (app ?? (await appWith(fake.routes, null, fake.db))).inject({
      method: 'POST',
      url: '/api/auth/support-session',
      headers: FROM_WEB_APP,
      payload: { code } as Record<string, unknown>,
    });

  it('sets the session cookie until access ends and says when that is', async () => {
    const fake = setUp();
    fake.startSupportSession.mockResolvedValue({
      token: SESSION_TOKEN,
      accessEndsAt: ACCESS_ENDS_AT,
    });
    const response = await start(fake, 'abcd-efgh-jkmn');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ next: 'app', accessEndsAt: ACCESS_ENDS_AT.toISOString() });
    expect(response.cookies[0]).toMatchObject({ name: SESSION_COOKIE_NAME, value: SESSION_TOKEN });
    // No cookie in this browser: nothing to protect.
    expect(fake.startSupportSession).toHaveBeenCalledWith(
      'ABCD-EFGH-JKMN',
      expect.any(String),
      undefined,
    );
    expect(response.body).not.toContain(SESSION_TOKEN);
  });

  it('passes the browser’s session cookie on, so a signed-in member is not replaced', async () => {
    const fake = setUp();
    fake.startSupportSession.mockRejectedValue(
      new AppError('member_session_active', 'Sign out of your own account first.'),
    );
    const app = await appWith(fake.routes, null, fake.db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/support-session',
      headers: withSession,
      payload: { code: 'ABCD-EFGH-JKMN' },
    });
    expect(fake.startSupportSession).toHaveBeenCalledWith(
      'ABCD-EFGH-JKMN',
      expect.any(String),
      SESSION_TOKEN,
    );
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'member_session_active' } });
    expect(response.cookies).toEqual([]);
  });

  it('refuses a malformed code without echoing it and without trying it', async () => {
    const fake = setUp();
    const response = await start(fake, 'SYNTHETIC-0000');
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('SYNTHETIC-0000');
    expect(fake.startSupportSession).not.toHaveBeenCalled();
  });

  it('answers a wrong code with unauthenticated and sets no cookie', async () => {
    const fake = setUp();
    fake.global.session.findFirst = vi.fn().mockResolvedValue(null);
    const response = await start(fake, 'ABCD-EFGH-JKMN');
    expect(response.statusCode).toBe(401);
    expect(response.cookies).toEqual([]);
  });

  it('limits each address to five codes a minute', async () => {
    const fake = setUp();
    fake.startSupportSession.mockRejectedValue(
      new AppError('unauthenticated', 'That code is not valid'),
    );
    const app = await appWith(fake.routes, null, fake.db);
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await start(fake, 'ABCD-EFGH-JKMN', app)).statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    expect(fake.startSupportSession).toHaveBeenCalledTimes(5);
  });
});

describe('POST /auth/accept-invite', () => {
  const secret = createToken();
  const token = formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret });

  function invite(overrides: Record<string, unknown> = {}) {
    return {
      id: MEMBER,
      userId: USER,
      status: 'invited',
      inviteTokenHash: hashToken(secret),
      inviteExpiresAt: new Date(NOW.getTime() + 1000),
      ...overrides,
    };
  }

  const accept = async (fake: ReturnType<typeof setUp>, body: Record<string, unknown> = {}) =>
    (await appWith(fake.routes, null, fake.db)).inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      headers: FROM_WEB_APP,
      payload: { token, name: SYNTHETIC.studentName, password: PASSWORD, ...body },
    });

  it('activates the membership with the name on it, sets the password, and audits the join', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null, createdByOrgId: ORG });
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });

    const response = await accept(fake);

    expect(response.json()).toEqual({ next: 'enrol_two_factor' });
    expect(fake.tenant.membership.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: 'active',
          displayName: SYNTHETIC.studentName,
          inviteTokenHash: null,
          inviteExpiresAt: null,
        },
      }),
    );
    const userUpdate = fake.global.user.update?.mock.calls[0]?.[0] as {
      data: Record<string, string>;
    };
    expect(Object.keys(userUpdate.data)).toEqual(['passwordHash']);
    expect(userUpdate.data.passwordHash?.startsWith('scrypt$')).toBe(true);
    expect(auditedActions(fake.tenant)).toEqual(['member.join']);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG,
        actorUserId: USER,
        resourceId: MEMBER,
      }) as unknown,
    });
  });

  it.each([
    ['a malformed token', { token: 'not-a-token' }, invite()],
    [
      'a wrong secret',
      { token: formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret: createToken() }) },
      invite(),
    ],
    ['an expired invite', {}, invite({ inviteExpiresAt: NOW })],
    ['an invite already accepted', {}, invite({ status: 'active', inviteTokenHash: null })],
    ['a membership in another organisation', {}, null],
  ])('gives one refusal for %s', async (_case, body, found) => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(found);
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null });
    const response = await accept(fake, body);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: 'not_found', message: 'This invite is not valid or has expired' },
    });
    // A wrong secret is counted (an update on the membership), so this checks
    // for an activation rather than for no update at all.
    expect(activations(fake)).toEqual([]);
  });

  it('counts a wrong secret against the invite only, never the invited person’s sign-in', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    const wrong = formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret: createToken() });
    expect((await accept(fake, { token: wrong })).statusCode).toBe(404);
    expect(membershipUpdates(fake)).toEqual([inviteFailure(hashToken(secret))]);
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('audits a wrong secret in the inviting organisation, by an unknown person', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    const wrong = formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret: createToken() });
    await accept(fake, { token: wrong });
    expect(auditedActions(fake.tenant)).toEqual(['member.invite_failed']);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG,
        actorUserId: UNKNOWN_PERSON,
        resourceType: 'member',
        resourceId: MEMBER,
      }) as unknown,
    });
  });

  it('accepts the correct secret after every audited failure is used', async () => {
    const fake = setUp();
    inviteFailuresAllAudited(fake);
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null, createdByOrgId: ORG });
    expect((await accept(fake)).json()).toEqual({ next: 'enrol_two_factor' });
    expect(auditedActions(fake.tenant)).toEqual(['member.join']);
  });

  it('refuses a wrong secret after every audited failure is used, and writes no audit event', async () => {
    const fake = setUp();
    inviteFailuresAllAudited(fake);
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    const wrong = formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret: createToken() });
    expect((await accept(fake, { token: wrong })).statusCode).toBe(404);
    expect(membershipUpdates(fake)).toEqual([inviteFailure(hashToken(secret))]);
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('counts nothing when the secret matches', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null, createdByOrgId: ORG });
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
    await accept(fake);
    // The only write to the invite is the one that makes it active.
    expect(membershipUpdates(fake)).toHaveLength(1);
    expect(activations(fake)).toHaveLength(1);
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('counts a wrong secret read before a resend against nothing, and audits nothing', async () => {
    const fake = setUp();
    const resentHash = hashToken(createToken());
    const stored = { inviteTokenHash: resentHash, inviteFailedAttemptCount: 0 };
    // The request read the invite before the resend; the database now holds the new secret.
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.tenant.membership.updateMany?.mockImplementation(
      (args: { where: { inviteTokenHash?: string }; data: Record<string, unknown> }) => {
        if (!isInviteFailureCount(args.data)) return Promise.resolve({ count: 1 });
        // Like the database: a filter without a hash condition matches the stored invite.
        const hash = args.where.inviteTokenHash;
        if (hash !== undefined && hash !== stored.inviteTokenHash) {
          return Promise.resolve({ count: 0 });
        }
        stored.inviteFailedAttemptCount += 1;
        return Promise.resolve({ count: 1 });
      },
    );
    const wrong = formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret: createToken() });
    expect((await accept(fake, { token: wrong })).statusCode).toBe(404);
    expect(stored.inviteFailedAttemptCount).toBe(0);
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('will not set the first password through another organisation’s invite while the first is pending', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({
      passwordHash: null,
      createdByOrgId: OTHER_ORG,
    });
    fake.tenant.membership.findFirst?.mockResolvedValue({
      inviteExpiresAt: new Date(NOW.getTime() + 1000),
    });
    const response = await accept(fake);
    expect(response.json()).toMatchObject({
      error: { code: 'not_found', message: 'This invite is not valid or has expired' },
    });
    // The right secret is not a failure, so nothing is written to the invite.
    expect(membershipUpdates(fake)).toEqual([]);
    expect(fake.global.user.update).not.toHaveBeenCalled();
  });

  it('lets another organisation’s invite set the first password once the first invite has expired', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({
      passwordHash: null,
      createdByOrgId: OTHER_ORG,
    });
    fake.tenant.membership.findFirst?.mockResolvedValue({ inviteExpiresAt: NOW });
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
    expect((await accept(fake)).json()).toEqual({ next: 'enrol_two_factor' });
  });

  it('signs a new person in straight away, waiting for two-factor setup', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null, createdByOrgId: ORG });
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
    const response = await accept(fake);
    const cookie = response.cookies.find((candidate) => candidate.name === SESSION_COOKIE_NAME);
    expect(cookie?.value).toBeTruthy();
    expect(response.body).not.toContain(cookie?.value ?? 'no cookie');
    expect(fake.global.session.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER,
        activeOrgId: ORG,
        expiresAt: new Date(NOW.getTime() + PENDING_SESSION_LIFETIME_MS),
      }) as unknown,
      select: { id: true },
    });
  });

  it('starts no session for a person sent to sign in', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash, createdByOrgId: ORG });
    const response = await accept(fake);
    expect(response.cookies).toEqual([]);
    expect(fake.global.session.create).not.toHaveBeenCalled();
  });

  it('refuses a password found in a breach, naming the field and not the value', async () => {
    const fake = setUp({ breached: true });
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null });
    const response = await accept(fake);
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('body.password');
    expect(response.body).not.toContain(PASSWORD);
    // The right secret is not a failure, so nothing is written to the invite.
    expect(membershipUpdates(fake)).toEqual([]);
  });

  it('takes no password from a person who already has one, and asks them to sign in and accept', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash, createdByOrgId: OTHER_ORG });
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
    // The same answer whether the password is theirs or not: it is never checked here.
    for (const password of [PASSWORD, 'another-password-000']) {
      expect((await accept(fake, { password })).json()).toEqual({ next: 'sign_in_to_accept' });
    }
    expect(activations(fake)).toEqual([]);
    expect(fake.global.user.update).not.toHaveBeenCalled();
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('rejects a short password without echoing it', async () => {
    const fake = setUp();
    const response = await accept(fake, { password: 'short-pw' });
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('short-pw');
  });
});

describe('POST /auth/accept-invite/current-user', () => {
  const secret = createToken();
  const token = formatInviteToken({ orgId: OTHER_ORG, membershipId: MEMBER, secret });
  const invite = {
    id: MEMBER,
    userId: USER,
    status: 'invited',
    inviteTokenHash: hashToken(secret),
    inviteExpiresAt: new Date(NOW.getTime() + 1000),
  };

  const acceptSignedIn = async (
    fake: ReturnType<typeof setUp>,
    body: Record<string, unknown> = { token },
  ) =>
    (await appWith(fake.routes, null, fake.db)).inject({
      method: 'POST',
      url: '/api/auth/accept-invite/current-user',
      headers: withSession,
      payload: body,
    });

  function signedIn(fake: ReturnType<typeof setUp>, overrides: Record<string, unknown> = {}) {
    fake.global.session.findUnique?.mockResolvedValue(
      storedSession({ twoFactorVerifiedAt: NOW, ...overrides }),
    );
    fake.tenant.membership.findUnique?.mockResolvedValue(invite);
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
    fake.global.organisation.findUnique?.mockResolvedValue({ id: OTHER_ORG, name: 'Other' });
  }

  it('joins the signed-in person to the inviting organisation and audits it there', async () => {
    const fake = setUp();
    signedIn(fake);
    const response = await acceptSignedIn(fake);
    expect(response.json()).toEqual({ organisation: { id: OTHER_ORG, name: 'Other' } });
    expect(fake.tenant.membership.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // The name stays the one the inviting organisation entered.
        data: { status: 'active', inviteTokenHash: null, inviteExpiresAt: null },
      }),
    );
    expect(fake.global.user.update).not.toHaveBeenCalled();
    expect(auditedActions(fake.tenant)).toEqual(['member.join']);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ orgId: OTHER_ORG, actorUserId: USER }) as unknown,
    });
  });

  it('refuses without a session', async () => {
    const fake = setUp();
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({
      method: 'POST',
      url: '/api/auth/accept-invite/current-user',
      headers: FROM_WEB_APP,
      payload: { token },
    });
    expect(response.statusCode).toBe(401);
    expect(fake.tenant.membership.findUnique).not.toHaveBeenCalled();
  });

  it('refuses a session that has not finished two-factor', async () => {
    const fake = setUp();
    signedIn(fake, { twoFactorVerifiedAt: null });
    expect((await acceptSignedIn(fake)).statusCode).toBe(401);
    expect(activations(fake)).toEqual([]);
  });

  it('refuses another signed-in person with not_found and counts the failure', async () => {
    const fake = setUp();
    signedIn(fake, { userId: 'ffffffffffffffffffffffff' });
    const response = await acceptSignedIn(fake);
    expect(response.statusCode).toBe(404);
    expect(membershipUpdates(fake)).toEqual([inviteFailure(hashToken(secret))]);
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('refuses another signed-in person after every audited failure is used, and writes no audit event', async () => {
    const fake = setUp();
    signedIn(fake, { userId: 'ffffffffffffffffffffffff' });
    inviteFailuresAllAudited(fake);
    expect((await acceptSignedIn(fake)).statusCode).toBe(404);
    expect(activations(fake)).toEqual([]);
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('joins the right signed-in person after every audited failure is used', async () => {
    const fake = setUp();
    signedIn(fake);
    inviteFailuresAllAudited(fake);
    expect((await acceptSignedIn(fake)).json()).toEqual({
      organisation: { id: OTHER_ORG, name: 'Other' },
    });
  });

  it('audits another signed-in person’s try with their own user ID, in the inviting organisation', async () => {
    const fake = setUp();
    const someoneElse = 'ffffffffffffffffffffffff';
    signedIn(fake, { userId: someoneElse });
    await acceptSignedIn(fake);
    expect(auditedActions(fake.tenant)).toEqual(['member.invite_failed']);
    expect(fake.tenant.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: OTHER_ORG,
        actorUserId: someoneElse,
        resourceType: 'member',
        resourceId: MEMBER,
      }) as unknown,
    });
  });

  it('counts a wrong secret', async () => {
    const fake = setUp();
    signedIn(fake);
    const wrong = formatInviteToken({
      orgId: OTHER_ORG,
      membershipId: MEMBER,
      secret: createToken(),
    });
    expect((await acceptSignedIn(fake, { token: wrong })).statusCode).toBe(404);
    expect(activations(fake)).toEqual([]);
    expect(fake.tenant.membership.updateMany).toHaveBeenCalledWith(
      inviteFailure(hashToken(secret)),
    );
    expect(fake.global.user.updateMany).not.toHaveBeenCalled();
  });

  it('takes no password', async () => {
    const fake = setUp();
    signedIn(fake);
    const response = await acceptSignedIn(fake, { token, password: PASSWORD });
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain(PASSWORD);
  });

  it('refuses a support session: it is nobody’s account', async () => {
    const fake = setUp();
    signedIn(fake, { supportAccessRequestId: SUPPORT_REQUEST, platformStaffId: STAFF });
    const response = await acceptSignedIn(fake);
    expect(response.statusCode).toBe(401);
    expect(fake.tenant.membership.updateMany).not.toHaveBeenCalled();
  });
});

describe('GET /auth/session', () => {
  const actor: Actor = { userId: USER, orgId: ORG, role: 'counsellor', branchIds: [] };

  it('says a support session is Admissions OS support, for this organisation only, and when it ends', async () => {
    const fake = setUp();
    const accessEndsAt = new Date(NOW.getTime() + 60 * 60_000);
    fake.global.organisation.findUnique?.mockResolvedValue({
      id: ORG,
      name: 'Synthetic A',
      status: 'active',
    });
    const response = await (
      await appWith(fake.routes, supportSessionActor(ORG, SUPPORT_REQUEST, accessEndsAt), fake.db)
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      user: { id: '000000000000000000000000', name: 'Admissions OS support', email: '' },
      organisation: { id: ORG, name: 'Synthetic A' },
      organisationStatus: 'active',
      role: 'owner',
      organisations: [{ id: ORG, name: 'Synthetic A' }],
      support: { accessEndsAt: accessEndsAt.toISOString() },
    });
    expect(fake.global.user.findUnique).not.toHaveBeenCalled();
    expect(auditedActions(fake.tenant)).toEqual(['support.read']);
  });

  it('refuses a request with no session', async () => {
    const fake = setUp();
    const response = await (
      await appWith(fake.routes, null, fake.db)
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.statusCode).toBe(401);
  });

  it('returns the person, the active organisation, the role and the other organisations', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue({
      id: USER,
      name: SYNTHETIC.studentName,
      email: SYNTHETIC.email,
      membershipOrgIds: [ORG, OTHER_ORG],
      passwordHash: 'must not be sent',
    });
    fake.tenant.membership.findFirst
      ?.mockResolvedValueOnce(activeMembership)
      .mockResolvedValueOnce({ ...activeMembership, orgId: OTHER_ORG });
    fake.global.organisation.findMany?.mockResolvedValue([
      { id: ORG, name: 'Synthetic A', status: 'active' },
      { id: OTHER_ORG, name: 'Synthetic B', status: 'suspended' },
    ]);
    const response = await (
      await appWith(fake.routes, actor, fake.db)
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.json()).toEqual({
      user: { id: USER, name: SYNTHETIC.studentName, email: SYNTHETIC.email },
      organisation: { id: ORG, name: 'Synthetic A' },
      organisationStatus: 'active',
      role: 'counsellor',
      organisations: [
        { id: ORG, name: 'Synthetic A' },
        { id: OTHER_ORG, name: 'Synthetic B' },
      ],
    });
  });

  function signedInMember(fake: ReturnType<typeof setUp>) {
    fake.global.user.findUnique?.mockResolvedValue({
      id: USER,
      email: SYNTHETIC.email,
      membershipOrgIds: [ORG],
    });
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    fake.global.organisation.findMany?.mockResolvedValue([
      { id: ORG, name: 'Synthetic A', status: 'active' },
    ]);
  }

  it('tells the owner how many support requests wait for their decision', async () => {
    const fake = setUp();
    signedInMember(fake);
    fake.tenant.supportAccessRequest.count?.mockResolvedValue(2);
    const response = await (
      await appWith(fake.routes, { ...actor, role: 'owner' }, fake.db)
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.json()).toMatchObject({ role: 'owner', waitingSupportRequests: 2 });
    // The tenant scope adds orgId on the real client; support-session.int.test.ts proves it.
    expect(fake.tenant.supportAccessRequest.count).toHaveBeenCalledWith({
      where: { status: 'requested' },
    });
  });

  it.each(['counsellor', 'finance', 'branch_manager'] as const)(
    'gives a %s no count and asks the database nothing for it',
    async (role) => {
      const fake = setUp();
      signedInMember(fake);
      const response = await (
        await appWith(fake.routes, { ...actor, role }, fake.db)
      ).inject({ method: 'GET', url: '/api/auth/session' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('waitingSupportRequests');
      expect(fake.tenant.supportAccessRequest.count).not.toHaveBeenCalled();
    },
  );

  it('gives a support session, which reads as the owner, no count', async () => {
    const fake = setUp();
    fake.global.organisation.findUnique?.mockResolvedValue({
      id: ORG,
      name: 'Synthetic A',
      status: 'active',
    });
    const accessEndsAt = new Date(NOW.getTime() + 60 * 60_000);
    const response = await (
      await appWith(fake.routes, supportSessionActor(ORG, SUPPORT_REQUEST, accessEndsAt), fake.db)
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.json()).not.toHaveProperty('waitingSupportRequests');
    expect(fake.tenant.supportAccessRequest.count).not.toHaveBeenCalled();
  });

  it('says when the active organisation is suspended', async () => {
    const fake = setUp();
    fake.global.user.findUnique?.mockResolvedValue({
      id: USER,
      email: SYNTHETIC.email,
      membershipOrgIds: [ORG],
    });
    fake.tenant.membership.findFirst?.mockResolvedValue(activeMembership);
    fake.global.organisation.findMany?.mockResolvedValue([
      { id: ORG, name: 'Synthetic A', status: 'suspended' },
    ]);
    const response = await (
      await appWith(fake.routes, actor, fake.db, 'suspended')
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ organisationStatus: 'suspended' });
    expect(fake.global.organisation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true, name: true, status: true } }),
    );
  });
});

describe('POST /auth/switch-organisation', () => {
  const actor: Actor = { userId: USER, orgId: ORG, role: 'owner', branchIds: [] };
  const switchTo = async (fake: ReturnType<typeof setUp>, payload: Record<string, unknown>) =>
    (await appWith(fake.routes, actor, fake.db)).inject({
      method: 'POST',
      url: '/api/auth/switch-organisation',
      headers: withSession,
      payload,
    });

  it('moves the session to an organisation where the person is an active member', async () => {
    const fake = setUp();
    fake.tenant.membership.findFirst?.mockResolvedValue({ ...activeMembership, orgId: OTHER_ORG });
    fake.global.organisation.findUnique?.mockResolvedValue({ id: OTHER_ORG, name: 'Synthetic B' });
    fake.global.session.findUnique?.mockResolvedValue(storedSession({ twoFactorVerifiedAt: NOW }));
    const response = await switchTo(fake, { organisationId: OTHER_ORG });
    expect(response.json()).toEqual({ organisation: { id: OTHER_ORG, name: 'Synthetic B' } });
    expect(fake.global.session.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: SESSION }, data: { activeOrgId: OTHER_ORG } }),
    );
    expect(auditedActions(fake.tenant)).toEqual([
      'auth.switch_organisation',
      'auth.switch_organisation',
    ]);
    // Both organisations' logs show the session moving: the one left and the one joined.
    expect(auditedOrganisations(fake).sort()).toEqual([ORG, OTHER_ORG].sort());
  });

  it('answers not_found for an organisation without an active membership', async () => {
    const fake = setUp();
    const response = await switchTo(fake, { organisationId: OTHER_ORG });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.global.session.update).not.toHaveBeenCalled();
  });

  it('lets a member of a suspended organisation move to another one', async () => {
    const fake = setUp();
    fake.tenant.membership.findFirst?.mockResolvedValue({ ...activeMembership, orgId: OTHER_ORG });
    fake.global.organisation.findUnique?.mockResolvedValue({ id: OTHER_ORG, name: 'Synthetic B' });
    fake.global.session.findUnique?.mockResolvedValue(storedSession({ twoFactorVerifiedAt: NOW }));
    const response = await (
      await appWith(fake.routes, actor, fake.db, 'suspended')
    ).inject({
      method: 'POST',
      url: '/api/auth/switch-organisation',
      headers: withSession,
      payload: { organisationId: OTHER_ORG },
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses an orgId field: the organisation is never taken from input', async () => {
    const fake = setUp();
    const response = await switchTo(fake, { orgId: OTHER_ORG });
    expect(response.statusCode).toBe(400);
  });
});
