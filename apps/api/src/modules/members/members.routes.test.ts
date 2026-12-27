import type { Role } from '@aos/shared';
import { describe, expect, it, vi } from 'vitest';
import type { EmailSender } from '../../platform/email/resend-email';
import { randomBytes } from 'node:crypto';
import { deriveFieldKey } from '../../platform/field-encryption';
import { MAX_AUDITED_INVITE_FAILURES, parseInviteToken } from '../../platform/auth/invite-token';
import { revokeSessionsInOrganisation } from '../../platform/auth/session';
import { hashToken } from '../../platform/auth/tokens';
import type { Actor } from '../../platform/context';
import {
  appWith,
  auditedActions,
  fakeDatabase,
  FROM_WEB_APP,
  TEST_WEB_ORIGIN,
} from '../../test/fake-app';
import { SYNTHETIC } from '../../test/synthetic';
import { memberRoutes } from './members.routes';
import {
  INVITE_LIFETIME_MS,
  INVITE_RESEND_WINDOW_MS,
  MAX_INVITE_RESENDS_PER_DAY,
} from './members.service';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OWNER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const INVITEE = 'cccccccccccccccccccccccc';
const MEMBER = 'dddddddddddddddddddddddd';
const BRANCH = 'eeeeeeeeeeeeeeeeeeeeeeee';
const NOW = new Date('2026-12-06T10:00:00Z');

const actorWithRole = (role: Role): Actor => ({ userId: OWNER, orgId: ORG, role, branchIds: [] });

function setUp(email?: { sender?: EmailSender; required?: boolean }) {
  const fake = fakeDatabase();
  const routes = memberRoutes({
    clock: () => NOW,
    webOrigin: TEST_WEB_ORIGIN,
    ...(email?.sender ? { emailSender: email.sender } : {}),
    fieldKey: deriveFieldKey(randomBytes(32)),
    ...(email?.required ? { requireEmail: true } : {}),
    revokeMemberSessions: (userId, orgId) =>
      revokeSessionsInOrganisation(fake.db.global, userId, orgId, NOW),
  });
  return { ...fake, routes };
}

const inviteBody = {
  email: SYNTHETIC.email,
  name: SYNTHETIC.studentName,
  role: 'counsellor',
  branchIds: [BRANCH],
};

describe('GET /members', () => {
  const list = async (fake: ReturnType<typeof setUp>, actor: Actor | null, url = '/api/members') =>
    (await appWith(fake.routes, actor, fake.db)).inject({ method: 'GET', url });

  it('refuses a request with no session', async () => {
    expect((await list(setUp(), null)).statusCode).toBe(401);
  });

  it('refuses a role the matrix does not list', async () => {
    expect((await list(setUp(), actorWithRole('counsellor'))).statusCode).toBe(403);
  });

  it('returns a page of members with only the listed fields', async () => {
    const fake = setUp();
    fake.tenant.membership.findMany?.mockResolvedValue([
      {
        id: MEMBER,
        userId: INVITEE,
        displayName: SYNTHETIC.studentName,
        role: 'counsellor',
        status: 'invited',
        branchIds: [BRANCH],
      },
    ]);
    fake.global.user.findMany?.mockResolvedValue([
      { id: INVITEE, email: SYNTHETIC.email, passwordHash: 'x' },
    ]);
    const response = await list(fake, actorWithRole('branch_manager'));
    expect(response.json()).toEqual({
      items: [
        {
          id: MEMBER,
          name: SYNTHETIC.studentName,
          email: SYNTHETIC.email,
          role: 'counsellor',
          status: 'invited',
          branchIds: [BRANCH],
        },
      ],
      nextCursor: null,
    });
  });

  it('reads one more row than the page to know whether there is a next page', async () => {
    const fake = setUp();
    const row = (id: string) => ({
      id,
      userId: INVITEE,
      displayName: SYNTHETIC.studentName,
      role: 'finance',
      status: 'active',
      branchIds: [],
    });
    fake.tenant.membership.findMany?.mockResolvedValue([row(MEMBER), row(BRANCH)]);
    fake.global.user.findMany?.mockResolvedValue([]);
    const response = await list(fake, actorWithRole('owner'), '/api/members?limit=1');
    expect(response.json()).toMatchObject({ nextCursor: MEMBER });
    expect(fake.tenant.membership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 2, orderBy: { id: 'asc' } }),
    );
  });

  it('rejects a cursor that is not a member id without echoing it', async () => {
    const response = await list(setUp(), actorWithRole('owner'), '/api/members?cursor=SYNTHETIC-X');
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('SYNTHETIC-X');
  });
});

describe('POST /members/invite', () => {
  it('emails a committed invite and keeps the token out of the response', async () => {
    const send = vi.fn().mockResolvedValue('accepted');
    const fake = setUp({ sender: { send }, required: true });
    newPerson(fake);
    const response = await invite(fake, actorWithRole('owner'));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ memberId: MEMBER, emailStatus: 'queued' });
    const createOutbox = fake.tenant.emailOutbox.create;
    expect(createOutbox).toHaveBeenCalledOnce();
    expect(createOutbox?.mock.calls[0]?.[0]).toMatchObject({
      data: { orgId: ORG, status: 'queued' },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses production-style invites before writing when email is unavailable', async () => {
    const fake = setUp({ required: true });
    const response = await invite(fake, actorWithRole('owner'));
    expect(response.statusCode).toBe(503);
    expect(auditedActions(fake.tenant)).toEqual([]);
  });
  const invite = async (
    fake: ReturnType<typeof setUp>,
    actor: Actor | null,
    payload: Record<string, unknown> = inviteBody,
  ) =>
    (await appWith(fake.routes, actor, fake.db)).inject({
      method: 'POST',
      url: '/api/members/invite',
      headers: FROM_WEB_APP,
      payload,
    });

  function newPerson(fake: ReturnType<typeof setUp>) {
    fake.tenant.branch.count?.mockResolvedValue(1);
    fake.global.user.create?.mockResolvedValue({ id: INVITEE });
    fake.tenant.membership.create?.mockResolvedValue({ id: MEMBER });
  }

  it('refuses a request with no session', async () => {
    expect((await invite(setUp(), null)).statusCode).toBe(401);
  });

  it('refuses a branch manager', async () => {
    const fake = setUp();
    expect((await invite(fake, actorWithRole('branch_manager'))).statusCode).toBe(403);
    expect(fake.global.user.create).not.toHaveBeenCalled();
  });

  it('creates the person and an invited membership, and returns the link once', async () => {
    const fake = setUp();
    newPerson(fake);
    const response = await invite(fake, actorWithRole('owner'));

    const body = response.json<{ memberId: string; inviteUrl: string }>();
    expect(Object.keys(body).sort()).toEqual(['inviteUrl', 'memberId']);
    expect(body.memberId).toBe(MEMBER);
    const prefix = `${TEST_WEB_ORIGIN}/accept-invite#token=`;
    expect(body.inviteUrl.startsWith(prefix)).toBe(true);
    const token = parseInviteToken(body.inviteUrl.slice(prefix.length));
    expect(token).toMatchObject({ orgId: ORG, membershipId: MEMBER });

    expect(fake.global.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { email: SYNTHETIC.email, membershipOrgIds: [ORG], createdByOrgId: ORG },
      }),
    );
    expect(fake.tenant.membership.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          userId: INVITEE,
          role: 'counsellor',
          displayName: SYNTHETIC.studentName,
          status: 'invited',
          inviteTokenHash: hashToken(token?.secret ?? ''),
          inviteExpiresAt: new Date(NOW.getTime() + INVITE_LIFETIME_MS),
          inviteFailedAttemptCount: 0,
          invitedByUserId: OWNER,
        }) as unknown,
      }),
    );
    expect(auditedActions(fake.tenant)).toEqual(['member.invite']);
  });

  describe('with allowed email domains', () => {
    const allowOnly = (fake: ReturnType<typeof setUp>, domains: string[]) =>
      fake.tenant.organisationProfile.findFirst?.mockResolvedValue({
        allowedEmailDomains: domains,
      });

    it('invites an address on an allowed domain, in any case', async () => {
      const fake = setUp();
      newPerson(fake);
      allowOnly(fake, ['other.invalid', 'synthetic.invalid']);
      const response = await invite(fake, actorWithRole('owner'), {
        ...inviteBody,
        email: 'Nobody@SYNTHETIC.invalid',
      });
      expect(response.statusCode).toBe(200);
      expect(fake.tenant.organisationProfile.findFirst).toHaveBeenCalledWith({
        select: { allowedEmailDomains: true },
      });
    });

    it('refuses an address outside the list before creating anyone, without echoing it', async () => {
      const fake = setUp();
      newPerson(fake);
      allowOnly(fake, ['other.invalid']);
      const response = await invite(fake, actorWithRole('owner'));
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: { code: 'email_domain_not_allowed' } });
      expect(response.body).not.toContain(SYNTHETIC.email);
      expect(response.body).not.toContain('synthetic.invalid');
      expect(fake.global.user.create).not.toHaveBeenCalled();
      expect(fake.global.user.update).not.toHaveBeenCalled();
      expect(fake.tenant.membership.create).not.toHaveBeenCalled();
      expect(auditedActions(fake.tenant)).toEqual([]);
    });

    it('refuses a subdomain of an allowed domain', async () => {
      const fake = setUp();
      newPerson(fake);
      allowOnly(fake, ['synthetic.invalid']);
      const response = await invite(fake, actorWithRole('owner'), {
        ...inviteBody,
        email: 'nobody@mail.synthetic.invalid',
      });
      expect(response.json()).toMatchObject({ error: { code: 'email_domain_not_allowed' } });
    });

    it('allows any domain when the list is empty', async () => {
      const fake = setUp();
      newPerson(fake);
      allowOnly(fake, []);
      expect((await invite(fake, actorWithRole('owner'))).statusCode).toBe(200);
    });
  });

  it('adds the organisation to a person who already has an account', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.global.user.findUnique?.mockResolvedValue({ id: INVITEE, membershipOrgIds: [BRANCH] });
    await invite(fake, actorWithRole('owner'));
    expect(fake.global.user.create).not.toHaveBeenCalled();
    expect(fake.global.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { membershipOrgIds: { push: ORG } } }),
    );
  });

  it('refuses to invite someone who is already an active member', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.global.user.findUnique?.mockResolvedValue({ id: INVITEE, membershipOrgIds: [ORG] });
    fake.tenant.membership.findFirst?.mockResolvedValue({ id: MEMBER, status: 'active' });
    const response = await invite(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('renews the invite of someone invited before', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.global.user.findUnique?.mockResolvedValue({ id: INVITEE, membershipOrgIds: [ORG] });
    fake.tenant.membership.findFirst?.mockResolvedValue({
      id: MEMBER,
      status: 'invited',
      inviteResentAt: [],
    });
    fake.tenant.membership.update?.mockResolvedValue({ id: MEMBER });
    const response = await invite(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({ memberId: MEMBER });
    expect(fake.tenant.membership.create).not.toHaveBeenCalled();
  });

  it('renews an invite with its failure count at zero and records when it was sent again', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.global.user.findUnique?.mockResolvedValue({ id: INVITEE, membershipOrgIds: [ORG] });
    fake.tenant.membership.findFirst?.mockResolvedValue({
      id: MEMBER,
      status: 'invited',
      inviteFailedAttemptCount: MAX_AUDITED_INVITE_FAILURES,
      inviteResentAt: [],
    });
    fake.tenant.membership.update?.mockResolvedValue({ id: MEMBER });
    expect((await invite(fake, actorWithRole('owner'))).json()).toMatchObject({
      memberId: MEMBER,
    });
    expect(fake.tenant.membership.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          inviteFailedAttemptCount: 0,
          inviteResentAt: [NOW],
        }) as unknown,
      }),
    );
  });

  it('refuses to send an invite again once it was resent the daily limit within the window', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.global.user.findUnique?.mockResolvedValue({ id: INVITEE, membershipOrgIds: [ORG] });
    const insideWindow = new Date(NOW.getTime() - INVITE_RESEND_WINDOW_MS + 1);
    fake.tenant.membership.findFirst?.mockResolvedValue({
      id: MEMBER,
      status: 'invited',
      inviteFailedAttemptCount: 0,
      inviteResentAt: Array<Date>(MAX_INVITE_RESENDS_PER_DAY).fill(insideWindow),
    });
    const response = await invite(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        message: 'This invite was sent again too many times in the last day. Try again later',
      },
    });
    expect(fake.tenant.membership.update).not.toHaveBeenCalled();
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('forgets resends older than the window', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.global.user.findUnique?.mockResolvedValue({ id: INVITEE, membershipOrgIds: [ORG] });
    const atWindowEdge = new Date(NOW.getTime() - INVITE_RESEND_WINDOW_MS);
    fake.tenant.membership.findFirst?.mockResolvedValue({
      id: MEMBER,
      status: 'invited',
      inviteFailedAttemptCount: 0,
      inviteResentAt: Array<Date>(MAX_INVITE_RESENDS_PER_DAY).fill(atWindowEdge),
    });
    fake.tenant.membership.update?.mockResolvedValue({ id: MEMBER });
    expect((await invite(fake, actorWithRole('owner'))).statusCode).toBe(200);
    expect(fake.tenant.membership.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ inviteResentAt: [NOW] }) as unknown,
      }),
    );
  });

  it('answers not_found for a branch outside the organisation', async () => {
    const fake = setUp();
    newPerson(fake);
    fake.tenant.branch.count?.mockResolvedValue(0);
    const response = await invite(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.global.user.create).not.toHaveBeenCalled();
  });

  it('refuses to invite an owner', async () => {
    const response = await invite(setUp(), actorWithRole('owner'), {
      ...inviteBody,
      role: 'owner',
    });
    expect(response.statusCode).toBe(400);
  });

  it('rejects a bad email without echoing it', async () => {
    const response = await invite(setUp(), actorWithRole('owner'), {
      ...inviteBody,
      email: 'SYNTHETIC-not-an-email',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('SYNTHETIC-not-an-email');
  });
});

describe.each([
  ['role', '/role', { role: 'finance' }, 'member.role_change', { role: 'finance' }],
  [
    'deactivate',
    '/deactivate',
    undefined,
    'member.deactivate',
    { status: 'deactivated', inviteTokenHash: null, inviteExpiresAt: null },
  ],
] as const)('POST /members/:memberId%s', (_name, suffix, payload, auditAction, expectedData) => {
  const change = async (fake: ReturnType<typeof setUp>, actor: Actor | null, memberId = MEMBER) =>
    (await appWith(fake.routes, actor, fake.db)).inject({
      method: 'POST',
      url: `/api/members/${memberId}${suffix}`,
      headers: FROM_WEB_APP,
      ...(payload ? { payload } : {}),
    });

  it('refuses a request with no session', async () => {
    expect((await change(setUp(), null)).statusCode).toBe(401);
  });

  it('refuses a role the matrix does not list', async () => {
    expect((await change(setUp(), actorWithRole('branch_manager'))).statusCode).toBe(403);
  });

  it('changes the member, ends their sessions in this organisation and audits it', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue({
      id: MEMBER,
      userId: INVITEE,
      role: 'counsellor',
      status: 'active',
    });
    fake.global.session.updateMany?.mockResolvedValue({ count: 2 });
    const response = await change(fake, actorWithRole('owner'));
    expect(response.json()).toEqual({ memberId: MEMBER });
    expect(fake.tenant.membership.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: MEMBER }, data: expectedData }),
    );
    expect(fake.global.session.updateMany).toHaveBeenCalledWith({
      where: {
        userId: INVITEE,
        activeOrgId: ORG,
        OR: [{ revokedAt: { isSet: false } }, { revokedAt: null }],
      },
      data: { revokedAt: NOW },
    });
    expect(auditedActions(fake.tenant)).toEqual([auditAction]);
  });

  it('answers not_found for a member of another organisation', async () => {
    const fake = setUp();
    const response = await change(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('refuses to change oneself', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue({
      id: MEMBER,
      userId: OWNER,
      status: 'active',
    });
    const response = await change(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.membership.update).not.toHaveBeenCalled();
  });

  it('refuses to change or deactivate an owner', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue({
      id: MEMBER,
      userId: INVITEE,
      role: 'owner',
      status: 'active',
    });
    const response = await change(fake, actorWithRole('owner'));
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', message: 'An owner cannot be changed or deactivated here' },
    });
    expect(fake.tenant.membership.update).not.toHaveBeenCalled();
    expect(fake.global.session.updateMany).not.toHaveBeenCalled();
    expect(auditedActions(fake.tenant)).toEqual([]);
  });

  it('refuses a deactivated member', async () => {
    const fake = setUp();
    fake.tenant.membership.findUnique?.mockResolvedValue({
      id: MEMBER,
      userId: INVITEE,
      status: 'deactivated',
    });
    expect((await change(fake, actorWithRole('owner'))).json()).toMatchObject({
      error: { code: 'conflict' },
    });
  });

  it('rejects a member id that is not an id without echoing it', async () => {
    const response = await change(setUp(), actorWithRole('owner'), 'SYNTHETIC-ID');
    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('SYNTHETIC-ID');
  });
});

describe('POST /members/:memberId/role', () => {
  it('refuses to make someone an owner', async () => {
    const fake = setUp();
    const response = await (
      await appWith(fake.routes, actorWithRole('owner'), fake.db)
    ).inject({
      method: 'POST',
      url: `/api/members/${MEMBER}/role`,
      headers: FROM_WEB_APP,
      payload: { role: 'owner' },
    });
    expect(response.statusCode).toBe(400);
  });
});
