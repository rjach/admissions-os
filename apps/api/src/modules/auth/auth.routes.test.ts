import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { formatInviteToken } from '../../platform/auth/invite-token';
import { hashPassword } from '../../platform/auth/password';
import { encryptSecret } from '../../platform/auth/secret-box';
import { SESSION_COOKIE_NAME } from '../../platform/auth/session-cookie';
import { createToken, hashToken } from '../../platform/auth/tokens';
import { createTotpSecret, totpAt, totpStepAt } from '../../platform/auth/totp';
import type { Actor } from '../../platform/context';
import { appWith, auditedActions, fakeDatabase, FROM_WEB_APP } from '../../test/fake-app';
import { SYNTHETIC } from '../../test/synthetic';
import { createStaffAuth } from '../../platform/auth/staff-auth';
import { authRoutes } from './auth.routes';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from '../../platform/auth/lockout';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_ORG = 'eeeeeeeeeeeeeeeeeeeeeeee';
const USER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const SESSION = 'cccccccccccccccccccccccc';
const MEMBER = 'dddddddddddddddddddddddd';
const NOW = new Date('2026-12-06T10:00:00Z');
const PASSWORD = 'synthetic-password-000';
const SESSION_TOKEN = 'synthetic-session-token';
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
  const routes = authRoutes({ auth });
  answerUpdates(fake);
  return { ...fake, routes, checkPasswordBreached };
}

const isClaim = (data: Record<string, unknown>) =>
  typeof data.failedSignInCount === 'object' &&
  data.failedSignInCount !== null &&
  'increment' in data.failedSignInCount;

/**
 * How the fake answers conditional user updates: the claim of an attempt
 * (refused when the account is locked or out of attempts), the claim of a
 * TOTP step (refused for a replay), and anything else.
 */
function answerUpdates(
  fake: ReturnType<typeof fakeDatabase>,
  answers: { attemptClaimed?: boolean; stepClaimed?: boolean } = {},
) {
  fake.global.user.updateMany?.mockImplementation((args: { data: Record<string, unknown> }) => {
    if (isClaim(args.data))
      return Promise.resolve({ count: answers.attemptClaimed === false ? 0 : 1 });
    if ('lastTotpStep' in args.data) {
      return Promise.resolve({ count: answers.stepClaimed === false ? 0 : 1 });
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
    expect(auditedActions(fake.tenant)).toEqual([]);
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
    fake.global.session.findUnique?.mockResolvedValue(storedSession());
    fake.global.user.findUnique?.mockResolvedValue({
      totpSecretEncrypted: encryptSecret(encryptionKey, totpSecret, USER),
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
      expect.objectContaining({ data: expect.objectContaining({ totpEnabledAt: NOW }) as unknown }),
    );
    expect(auditedActions(fake.tenant)).toEqual(['auth.two_factor_enrol', 'auth.sign_in']);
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

    expect(response.json()).toEqual({ next: 'sign_in' });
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
    expect(fake.tenant.membership.updateMany).not.toHaveBeenCalled();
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
    expect(fake.tenant.membership.updateMany).not.toHaveBeenCalled();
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
    expect((await accept(fake)).json()).toEqual({ next: 'sign_in' });
  });

  it('refuses a password found in a breach, naming the field and not the value', async () => {
    const fake = setUp({ breached: true });
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash: null });
    const response = await accept(fake);
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('body.password');
    expect(response.body).not.toContain(PASSWORD);
    expect(fake.tenant.membership.updateMany).not.toHaveBeenCalled();
  });

  it('asks a person who already has a password for that password', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue(invite());
    fake.global.user.findUnique?.mockResolvedValue({ passwordHash });
    fake.tenant.membership.updateMany?.mockResolvedValue({ count: 1 });
    const refused = await accept(fake, { password: 'another-password-000' });
    expect(refused.statusCode).toBe(404);
    const accepted = await accept(fake);
    expect(accepted.json()).toEqual({ next: 'sign_in' });
    expect(fake.global.user.update).not.toHaveBeenCalled();
  });

  it('rejects a short password without echoing it', async () => {
    const fake = setUp();
    const response = await accept(fake, { password: 'short-pw' });
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('short-pw');
  });
});

describe('GET /auth/session', () => {
  const actor: Actor = { userId: USER, orgId: ORG, role: 'counsellor', branchIds: [] };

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
      { id: ORG, name: 'Synthetic A' },
      { id: OTHER_ORG, name: 'Synthetic B' },
    ]);
    const response = await (
      await appWith(fake.routes, actor, fake.db)
    ).inject({ method: 'GET', url: '/api/auth/session' });
    expect(response.json()).toEqual({
      user: { id: USER, name: SYNTHETIC.studentName, email: SYNTHETIC.email },
      organisation: { id: ORG, name: 'Synthetic A' },
      role: 'counsellor',
      organisations: [
        { id: ORG, name: 'Synthetic A' },
        { id: OTHER_ORG, name: 'Synthetic B' },
      ],
    });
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
    expect(auditedActions(fake.tenant)).toEqual(['auth.switch_organisation']);
  });

  it('answers not_found for an organisation without an active membership', async () => {
    const fake = setUp();
    const response = await switchTo(fake, { organisationId: OTHER_ORG });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.global.session.update).not.toHaveBeenCalled();
  });

  it('refuses an orgId field: the organisation is never taken from input', async () => {
    const fake = setUp();
    const response = await switchTo(fake, { orgId: OTHER_ORG });
    expect(response.statusCode).toBe(400);
  });
});
