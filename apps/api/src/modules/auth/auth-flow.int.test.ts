import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  formatInviteToken,
  MAX_AUDITED_INVITE_FAILURES,
  parseInviteToken,
} from '../../platform/auth/invite-token';
import { createToken, hashToken } from '../../platform/auth/tokens';
import { totpAt } from '../../platform/auth/totp';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  acceptAndEnrol,
  base32Decode,
  buildAuthApp,
  createOrganisation,
  get,
  inviteOwner,
  post,
  sessionCookieFrom,
  SYNTHETIC_PASSWORD,
  TestClock,
  tokenFromInviteUrl,
  uniqueSuffix,
} from '../../test/auth-harness';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from '../../platform/auth/lockout';
import {
  INVITE_LIFETIME_MS,
  INVITE_RESEND_WINDOW_MS,
  MAX_INVITE_RESENDS_PER_DAY,
} from '../members';

/**
 * Staff sign-in end to end on a real MongoDB: invite, accept, sign in, enrol
 * two-factor, use the session, sign out. Then the controls around it: tenant
 * isolation through the member routes, lockout, and revocation on deactivation.
 */

let db: Database;

beforeAll(() => {
  db = createDatabase(inject('databaseUrl'));
});

afterAll(async () => {
  await db.disconnect();
});

const emailFor = (label: string) => `${label}-${uniqueSuffix()}@synthetic.invalid`;

async function ownerOfNewOrganisation(label: string) {
  const clock = new TestClock();
  const app = await buildAuthApp(db, clock);
  const orgId = await createOrganisation(db, label);
  const email = emailFor(label);
  const inviteUrl = await inviteOwner(db, orgId, email, clock.now());
  const owner = await acceptAndEnrol(app, clock, inviteUrl);
  return { app, clock, orgId, email, owner };
}

describe('the whole sign-in flow', () => {
  it('takes an invited owner from invite link to a working session and out again', async () => {
    const { app, clock, orgId, email, owner } = await ownerOfNewOrganisation('flow');

    const session = await get(app, '/auth/session', owner.cookie);
    expect(session.statusCode).toBe(200);
    expect(session.json()).toMatchObject({
      user: { email, name: 'Synthetic Person' },
      organisation: { id: orgId, name: 'Synthetic flow' },
      role: 'owner',
      organisations: [{ id: orgId }],
    });

    clock.nextTotpStep();
    const again = await post(app, '/auth/sign-in', { email, password: SYNTHETIC_PASSWORD });
    expect(again.json()).toEqual({ next: 'two_factor' });
    const pending = sessionCookieFrom(again);
    expect((await get(app, '/auth/session', pending)).statusCode).toBe(401);
    const verified = await post(
      app,
      '/auth/two-factor',
      { code: totpAt(owner.totpSecret, clock.now()) },
      pending,
    );
    expect(verified.json()).toEqual({ next: 'app' });
    const secondSession = sessionCookieFrom(verified);
    expect(secondSession).not.toBe(pending);
    expect((await get(app, '/auth/session', pending)).statusCode).toBe(401);

    const signedOut = await post(app, '/auth/sign-out', undefined, secondSession);
    expect(signedOut.json()).toEqual({ next: 'sign_in' });
    expect((await get(app, '/auth/session', secondSession)).statusCode).toBe(401);
  });

  it('signs a new person in on acceptance, able only to set up two-factor, once', async () => {
    const clock = new TestClock();
    const app = await buildAuthApp(db, clock);
    const orgId = await createOrganisation(db, 'pending');
    const inviteUrl = await inviteOwner(db, orgId, emailFor('pending'), clock.now());
    const accepted = await post(app, '/auth/accept-invite', {
      token: tokenFromInviteUrl(inviteUrl),
      name: 'Synthetic Person',
      password: SYNTHETIC_PASSWORD,
    });
    expect(accepted.json()).toEqual({ next: 'enrol_two_factor' });
    const pending = sessionCookieFrom(accepted);
    expect((await get(app, '/auth/session', pending)).statusCode).toBe(401);

    expect((await post(app, '/auth/two-factor/enrol', undefined, pending)).statusCode).toBe(200);
    const again = await post(app, '/auth/two-factor/enrol', undefined, pending);
    expect(again.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('will not confirm, from one pending sign-in, a secret a second pending sign-in swapped in', async () => {
    const clock = new TestClock();
    const app = await buildAuthApp(db, clock);
    const orgId = await createOrganisation(db, 'swap');
    const email = emailFor('swap');
    const inviteUrl = await inviteOwner(db, orgId, email, clock.now());
    const accepted = await post(app, '/auth/accept-invite', {
      token: tokenFromInviteUrl(inviteUrl),
      name: 'Synthetic Person',
      password: SYNTHETIC_PASSWORD,
    });
    const realPerson = sessionCookieFrom(accepted);
    const secondSignIn = await post(app, '/auth/sign-in', { email, password: SYNTHETIC_PASSWORD });
    const holderOfPassword = sessionCookieFrom(secondSignIn);

    await post(app, '/auth/two-factor/enrol', undefined, realPerson);
    const swapped = await post(app, '/auth/two-factor/enrol', undefined, holderOfPassword);
    const swappedSecret = base32Decode(swapped.json<{ secret: string }>().secret);

    const confirm = await post(
      app,
      '/auth/two-factor/enrol/confirm',
      { code: totpAt(swappedSecret, clock.now()) },
      realPerson,
    );
    expect(confirm.json()).toMatchObject({ error: { code: 'conflict' } });
    const person = await db.global.user.findUnique({ where: { email }, select: { id: true } });
    expect(await lastAuditEventIn(orgId)).toEqual({
      action: 'auth.two_factor_enrol_replaced',
      actorUserId: person?.id,
    });
    const stored = await db.global.user.findUnique({
      where: { email },
      select: { totpEnabledAt: true },
    });
    expect(stored?.totpEnabledAt).toBeNull();
  });

  it('refuses a TOTP code that was already used', async () => {
    const { app, clock, email, owner } = await ownerOfNewOrganisation('replay');
    const code = totpAt(owner.totpSecret, clock.now());
    const pending = sessionCookieFrom(
      await post(app, '/auth/sign-in', { email, password: SYNTHETIC_PASSWORD }),
    );
    const replayed = await post(app, '/auth/two-factor', { code }, pending);
    expect(replayed.statusCode).toBe(401);
  });

  it('accepts an invite only once', async () => {
    const clock = new TestClock();
    const app = await buildAuthApp(db, clock);
    const orgId = await createOrganisation(db, 'once');
    const inviteUrl = await inviteOwner(db, orgId, emailFor('once'), clock.now());
    const token = inviteUrl.slice(inviteUrl.indexOf('#token=') + '#token='.length);
    const body = { token, name: 'Synthetic Person', password: SYNTHETIC_PASSWORD };
    expect((await post(app, '/auth/accept-invite', body)).statusCode).toBe(200);
    const second = await post(app, '/auth/accept-invite', body);
    expect(second.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('writes the sign-in and join events in the organisation audit log', async () => {
    const { orgId } = await ownerOfNewOrganisation('audit');
    const actions = await runWithContext(
      {
        requestId: 'audit-check',
        actor: { userId: '0123456789abcdef01234567', orgId, role: 'owner', branchIds: [] },
      },
      () =>
        db.tenant.auditEvent.findMany({ select: { action: true }, orderBy: { occurredAt: 'asc' } }),
    );
    expect(actions.map((event) => event.action)).toEqual([
      'member.join',
      'auth.two_factor_enrol',
      'auth.sign_in',
    ]);
  });
});

describe('two organisations', () => {
  it('lets owner A read only A’s audit log, even with a cursor from B', async () => {
    const a = await ownerOfNewOrganisation('audit-a');
    const b = await ownerOfNewOrganisation('audit-b');
    const invitedInB = await post(
      b.app,
      '/members/invite',
      {
        email: emailFor('audit-b-member'),
        name: 'Synthetic B Member',
        role: 'counsellor',
        branchIds: [],
      },
      b.owner.cookie,
    );
    const memberOfB = invitedInB.json<{ memberId: string }>().memberId;

    interface Page {
      items: { id: string; resourceId: string | null }[];
    }
    const logOfB = (await get(b.app, '/audit-events?limit=100', b.owner.cookie)).json<Page>();
    const eventOfB = logOfB.items.find((item) => item.resourceId === memberOfB);
    expect(eventOfB).toBeDefined();
    const idsOfB = new Set(logOfB.items.map((item) => item.id));

    const logOfA = await get(a.app, '/audit-events?limit=100', a.owner.cookie);
    expect(logOfA.statusCode).toBe(200);
    const itemsOfA = logOfA.json<Page>().items;
    expect(itemsOfA.length).toBeGreaterThan(0);
    expect(itemsOfA.filter((item) => idsOfB.has(item.id))).toEqual([]);

    const pagedFromB = await get(
      a.app,
      `/audit-events?limit=100&cursor=${eventOfB?.id ?? ''}`,
      a.owner.cookie,
    );
    expect(pagedFromB.json<Page>().items.filter((item) => idsOfB.has(item.id))).toEqual([]);
  });

  it('lets owner A list, change and deactivate only A’s members', async () => {
    const a = await ownerOfNewOrganisation('iso-a');
    const b = await ownerOfNewOrganisation('iso-b');
    const invitedInB = await post(
      b.app,
      '/members/invite',
      {
        email: emailFor('iso-b-member'),
        name: 'Synthetic B Member',
        role: 'counsellor',
        branchIds: [],
      },
      b.owner.cookie,
    );
    const memberOfB = invitedInB.json<{ memberId: string }>().memberId;

    const listedByA = await get(a.app, '/members', a.owner.cookie);
    const idsSeenByA = listedByA.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(idsSeenByA).toHaveLength(1);
    expect(idsSeenByA).not.toContain(memberOfB);

    const roleChange = await post(
      a.app,
      `/members/${memberOfB}/role`,
      { role: 'finance' },
      a.owner.cookie,
    );
    expect(roleChange.json()).toMatchObject({ error: { code: 'not_found' } });
    const deactivation = await post(
      a.app,
      `/members/${memberOfB}/deactivate`,
      undefined,
      a.owner.cookie,
    );
    expect(deactivation.json()).toMatchObject({ error: { code: 'not_found' } });

    const listedByB = await get(b.app, '/members', b.owner.cookie);
    expect(
      listedByB.json<{ items: { id: string; role: string; status: string }[] }>().items,
    ).toContainEqual(
      expect.objectContaining({ id: memberOfB, role: 'counsellor', status: 'invited' }),
    );
  });

  it('will not let B’s invite set the first password of a person A invited first', async () => {
    const a = await ownerOfNewOrganisation('first-a');
    const b = await ownerOfNewOrganisation('first-b');
    const email = emailFor('first-person');
    const body = { email, name: 'Synthetic Person', role: 'counsellor', branchIds: [] };
    const fromA = await post(a.app, '/members/invite', body, a.owner.cookie);
    const fromB = await post(b.app, '/members/invite', body, b.owner.cookie);
    const accept = (inviteUrl: string) =>
      post(b.app, '/auth/accept-invite', {
        token: inviteUrl.slice(inviteUrl.indexOf('#token=') + '#token='.length),
        name: 'Someone Else',
        password: SYNTHETIC_PASSWORD,
      });

    const throughB = await accept(fromB.json<{ inviteUrl: string }>().inviteUrl);
    expect(throughB.json()).toMatchObject({ error: { code: 'not_found' } });
    const throughA = await accept(fromA.json<{ inviteUrl: string }>().inviteUrl);
    expect(throughA.statusCode).toBe(200);

    const listedByA = await get(a.app, '/members', a.owner.cookie);
    expect(listedByA.json<{ items: { email: string; name: string }[] }>().items).toContainEqual(
      expect.objectContaining({ email, name: 'Someone Else' }),
    );
    const listedByB = await get(b.app, '/members', b.owner.cookie);
    expect(listedByB.json<{ items: { email: string; name: string }[] }>().items).toContainEqual(
      expect.objectContaining({ email, name: 'Synthetic Person' }),
    );
  });

  it('records a switch in the organisation left and the one joined', async () => {
    const a = await ownerOfNewOrganisation('switch-log-a');
    const b = await ownerOfNewOrganisation('switch-log-b');
    const invited = await post(
      b.app,
      '/members/invite',
      { email: a.email, name: 'Synthetic Person', role: 'counsellor', branchIds: [] },
      b.owner.cookie,
    );
    const token = tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl);
    await post(a.app, '/auth/accept-invite/current-user', { token }, a.owner.cookie);
    const switched = await post(
      a.app,
      '/auth/switch-organisation',
      { organisationId: b.orgId },
      a.owner.cookie,
    );
    expect(switched.statusCode).toBe(200);
    expect((await auditedActionsIn(a.orgId)).at(-1)).toBe('auth.switch_organisation');
    expect((await auditedActionsIn(b.orgId)).at(-1)).toBe('auth.switch_organisation');
  });

  it('will not switch a session into an organisation the person does not belong to', async () => {
    const a = await ownerOfNewOrganisation('switch-a');
    const b = await ownerOfNewOrganisation('switch-b');
    const response = await post(
      a.app,
      '/auth/switch-organisation',
      { organisationId: b.orgId },
      a.owner.cookie,
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect((await get(a.app, '/auth/session', a.owner.cookie)).json()).toMatchObject({
      organisation: { id: a.orgId },
    });
  });
});

describe('accepting an invite with an existing account', () => {
  it('takes no password, and joins only from inside the person’s own signed-in session', async () => {
    const a = await ownerOfNewOrganisation('existing-a');
    const b = await ownerOfNewOrganisation('existing-b');
    const invited = await post(
      b.app,
      '/members/invite',
      { email: a.email, name: 'Synthetic Name In B', role: 'counsellor', branchIds: [] },
      b.owner.cookie,
    );
    const token = tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl);

    const withPassword = await post(b.app, '/auth/accept-invite', {
      token,
      name: 'Someone Else',
      password: SYNTHETIC_PASSWORD,
    });
    expect(withPassword.json()).toEqual({ next: 'sign_in_to_accept' });
    const stillInvited = await get(b.app, '/members', b.owner.cookie);
    expect(
      stillInvited.json<{ items: { email: string; status: string }[] }>().items,
    ).toContainEqual(expect.objectContaining({ email: a.email, status: 'invited' }));

    // B's owner is signed in too, but the invite is not theirs.
    const wrongPerson = await post(
      b.app,
      '/auth/accept-invite/current-user',
      { token },
      b.owner.cookie,
    );
    expect(wrongPerson.json()).toMatchObject({ error: { code: 'not_found' } });
    const ownerOfB = await db.global.user.findUnique({
      where: { email: b.email },
      select: { id: true },
    });
    expect(await lastAuditEventIn(b.orgId)).toEqual({
      action: 'member.invite_failed',
      actorUserId: ownerOfB?.id,
    });

    const joined = await post(a.app, '/auth/accept-invite/current-user', { token }, a.owner.cookie);
    expect(joined.json()).toEqual({ organisation: { id: b.orgId, name: 'Synthetic existing-b' } });
    const session = await get(a.app, '/auth/session', a.owner.cookie);
    expect(session.json<{ organisations: { id: string }[] }>().organisations).toContainEqual(
      expect.objectContaining({ id: b.orgId }),
    );
    const listedByB = await get(b.app, '/members', b.owner.cookie);
    expect(
      listedByB.json<{ items: { email: string; name: string; status: string }[] }>().items,
    ).toContainEqual(
      expect.objectContaining({ email: a.email, name: 'Synthetic Name In B', status: 'active' }),
    );
  });
  it('audits the wrong signed-in person bringing the right link up to the cap, and the right person still joins', async () => {
    const a = await ownerOfNewOrganisation('wrong-person-a');
    const b = await ownerOfNewOrganisation('wrong-person-b');
    const invited = await post(
      b.app,
      '/members/invite',
      { email: a.email, name: 'Synthetic Name In B', role: 'counsellor', branchIds: [] },
      b.owner.cookie,
    );
    const token = tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl);
    for (let attempt = 0; attempt < MAX_AUDITED_INVITE_FAILURES + 2; attempt++) {
      const wrongPerson = await post(
        b.app,
        '/auth/accept-invite/current-user',
        { token },
        b.owner.cookie,
      );
      expect(wrongPerson.json()).toMatchObject({ error: { code: 'not_found' } });
    }
    const expected = [
      'member.invite',
      ...Array<string>(MAX_AUDITED_INVITE_FAILURES).fill('member.invite_failed'),
    ];
    expect((await auditedActionsIn(b.orgId)).slice(-expected.length)).toEqual(expected);

    const joined = await post(a.app, '/auth/accept-invite/current-user', { token }, a.owner.cookie);
    expect(joined.json()).toEqual({
      organisation: { id: b.orgId, name: 'Synthetic wrong-person-b' },
    });
  });
});

describe('refusing an invite', () => {
  async function invitedCounsellor(label: string) {
    const owner = await ownerOfNewOrganisation(label);
    const invited = await post(
      owner.app,
      '/members/invite',
      { email: emailFor(label), name: 'Synthetic Person', role: 'counsellor', branchIds: [] },
      owner.owner.cookie,
    );
    const token = tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl);
    const parsed = parseInviteToken(token);
    if (!parsed) throw new Error('The invite link has no token');
    const accept = (candidate: string) =>
      post(owner.app, '/auth/accept-invite', {
        token: candidate,
        name: 'Synthetic Person',
        password: SYNTHETIC_PASSWORD,
      });
    return { ...owner, token, parsed, accept };
  }

  it('answers not_found for a token whose organisation was swapped for another', async () => {
    const a = await invitedCounsellor('swap-a');
    const b = await ownerOfNewOrganisation('swap-b');
    const swapped = formatInviteToken({ ...a.parsed, orgId: b.orgId });
    expect((await a.accept(swapped)).json()).toMatchObject({ error: { code: 'not_found' } });
    // The real token still works: the swapped one never reached A's invite.
    expect((await a.accept(a.token)).json()).toEqual({ next: 'enrol_two_factor' });
  });

  it('answers not_found once the invite has expired', async () => {
    const invite = await invitedCounsellor('expired');
    invite.clock.advance(INVITE_LIFETIME_MS);
    expect((await invite.accept(invite.token)).json()).toMatchObject({
      error: { code: 'not_found' },
    });
  });

  it('answers not_found for a wrong secret, and the right one still works', async () => {
    const invite = await invitedCounsellor('wrong-secret');
    const wrong = formatInviteToken({ ...invite.parsed, secret: createToken() });
    expect((await invite.accept(wrong)).json()).toMatchObject({ error: { code: 'not_found' } });
    expect((await invite.accept(invite.token)).json()).toEqual({ next: 'enrol_two_factor' });
  });
});

describe('guessing an invite', () => {
  it('keeps the real link working after more wrong secrets than are audited', async () => {
    const owner = await ownerOfNewOrganisation('guess');
    const invited = await post(
      owner.app,
      '/members/invite',
      { email: emailFor('guessed'), name: 'Synthetic Person', role: 'counsellor', branchIds: [] },
      owner.owner.cookie,
    );
    const token = tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl);
    const parsed = parseInviteToken(token);
    if (!parsed) throw new Error('The invite link has no token');
    const accept = (candidate: string) =>
      post(owner.app, '/auth/accept-invite', {
        token: candidate,
        name: 'Synthetic Person',
        password: SYNTHETIC_PASSWORD,
      });

    for (let attempt = 0; attempt < MAX_AUDITED_INVITE_FAILURES + 1; attempt++) {
      const wrong = await accept(formatInviteToken({ ...parsed, secret: createToken() }));
      expect(wrong.json()).toMatchObject({ error: { code: 'not_found' } });
    }
    expect((await accept(token)).json()).toEqual({ next: 'enrol_two_factor' });
  });
});

describe('guessing another consultancy’s staff invite', () => {
  async function bInvitesAsOwner() {
    const a = await ownerOfNewOrganisation('target-a');
    const b = await ownerOfNewOrganisation('attacker-b');
    const inviteBody = {
      email: a.email,
      name: 'Synthetic Person',
      role: 'counsellor',
      branchIds: [],
    };
    const invited = await post(b.app, '/members/invite', inviteBody, b.owner.cookie);
    const parsed = parseInviteToken(
      tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl),
    );
    if (!parsed) throw new Error('The invite link has no token');
    const guess = () =>
      post(b.app, '/auth/accept-invite', {
        token: formatInviteToken({ ...parsed, secret: createToken() }),
        name: 'Synthetic Person',
        password: SYNTHETIC_PASSWORD,
      });
    return { a, b, guess };
  }

  it('does not lock the invited person’s account, and audits each counted try in the inviting organisation', async () => {
    const { a, b, guess } = await bInvitesAsOwner();
    const auditedInABefore = await auditedActionsIn(a.orgId);
    for (let attempt = 0; attempt < MAX_AUDITED_INVITE_FAILURES + 1; attempt++) {
      expect((await guess()).json()).toMatchObject({ error: { code: 'not_found' } });
    }
    const signIn = await post(a.app, '/auth/sign-in', {
      email: a.email,
      password: SYNTHETIC_PASSWORD,
    });
    expect(signIn.json()).toEqual({ next: 'two_factor' });
    expect(await auditedActionsIn(a.orgId)).toEqual(auditedInABefore);
    // One event per counted try. The try refused for having none left writes nothing.
    const expected = [
      'member.invite',
      ...Array<string>(MAX_AUDITED_INVITE_FAILURES).fill('member.invite_failed'),
    ];
    expect((await auditedActionsIn(b.orgId)).slice(-expected.length)).toEqual(expected);
  });
});

describe('sending an invite again', () => {
  async function invitedPerson(label: string) {
    const owner = await ownerOfNewOrganisation(label);
    const body = {
      email: emailFor(label),
      name: 'Synthetic Person',
      role: 'counsellor',
      branchIds: [],
    };
    const sendInvite = (cookie = owner.owner.cookie) =>
      post(owner.app, '/members/invite', body, cookie);
    const accept = (token: string) =>
      post(owner.app, '/auth/accept-invite', {
        token,
        name: 'Synthetic Person',
        password: SYNTHETIC_PASSWORD,
      });
    const tokenOf = (response: Awaited<ReturnType<typeof sendInvite>>) =>
      tokenFromInviteUrl(response.json<{ inviteUrl: string }>().inviteUrl);
    const guess = async (token: string) => {
      const parsed = parseInviteToken(token);
      if (!parsed) throw new Error('The invite link has no token');
      return accept(formatInviteToken({ ...parsed, secret: createToken() }));
    };
    return { ...owner, sendInvite, accept, tokenOf, guess };
  }

  it('replaces the secret: the earlier link stops working and the new one works', async () => {
    const invite = await invitedPerson('resend-fresh');
    const first = invite.tokenOf(await invite.sendInvite());
    for (let attempt = 0; attempt < MAX_AUDITED_INVITE_FAILURES; attempt++)
      await invite.guess(first);

    const resent = await invite.sendInvite();
    expect(resent.statusCode).toBe(200);
    expect((await invite.accept(first)).json()).toMatchObject({ error: { code: 'not_found' } });
    expect((await invite.accept(invite.tokenOf(resent))).json()).toEqual({
      next: 'enrol_two_factor',
    });
  });

  it('refuses one more send than the daily limit, and sends again once the day has passed', async () => {
    const invite = await invitedPerson('resend-limit');
    await invite.sendInvite();
    for (let resend = 0; resend < MAX_INVITE_RESENDS_PER_DAY; resend++) {
      expect((await invite.sendInvite()).statusCode).toBe(200);
    }
    expect((await invite.sendInvite()).json()).toMatchObject({ error: { code: 'conflict' } });

    invite.clock.advance(INVITE_RESEND_WINDOW_MS);
    // A day is longer than a staff session stays idle, so the owner signs in again.
    const pending = sessionCookieFrom(
      await post(invite.app, '/auth/sign-in', {
        email: invite.email,
        password: SYNTHETIC_PASSWORD,
      }),
    );
    const verified = await post(
      invite.app,
      '/auth/two-factor',
      { code: totpAt(invite.owner.totpSecret, invite.clock.now()) },
      pending,
    );
    const later = await invite.sendInvite(sessionCookieFrom(verified));
    expect(later.statusCode).toBe(200);
    expect((await invite.accept(invite.tokenOf(later))).json()).toEqual({
      next: 'enrol_two_factor',
    });
  });
});

async function lastAuditEventIn(orgId: string) {
  return runWithContext(
    {
      requestId: 'audit-check',
      actor: { userId: '0123456789abcdef01234567', orgId, role: 'owner', branchIds: [] },
    },
    () =>
      db.tenant.auditEvent.findFirst({
        select: { action: true, actorUserId: true },
        orderBy: { occurredAt: 'desc' },
      }),
  );
}

async function auditedActionsIn(orgId: string): Promise<string[]> {
  const events = await runWithContext(
    {
      requestId: 'audit-check',
      actor: { userId: '0123456789abcdef01234567', orgId, role: 'owner', branchIds: [] },
    },
    () =>
      db.tenant.auditEvent.findMany({ select: { action: true }, orderBy: { occurredAt: 'asc' } }),
  );
  return events.map((event) => event.action);
}

describe('lockout', () => {
  it('locks the account after five wrong passwords, even for the right one, for 15 minutes', async () => {
    const { app, clock, email } = await ownerOfNewOrganisation('lockout');
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) {
      const wrong = await post(app, '/auth/sign-in', { email, password: 'wrong-password-000' });
      expect(wrong.statusCode).toBe(401);
    }
    const locked = await post(app, '/auth/sign-in', { email, password: SYNTHETIC_PASSWORD });
    expect(locked.json()).toMatchObject({
      error: { code: 'unauthenticated', message: 'Email or password is wrong' },
    });

    clock.advance(LOCKOUT_MS);
    const unlocked = await post(app, '/auth/sign-in', { email, password: SYNTHETIC_PASSWORD });
    expect(unlocked.json()).toEqual({ next: 'two_factor' });
  });

  it('records each failure and the lock in every organisation the person works in', async () => {
    const a = await ownerOfNewOrganisation('failed-a');
    const b = await ownerOfNewOrganisation('failed-b');
    const invited = await post(
      b.app,
      '/members/invite',
      { email: a.email, name: 'Synthetic Person', role: 'counsellor', branchIds: [] },
      b.owner.cookie,
    );
    const token = tokenFromInviteUrl(invited.json<{ inviteUrl: string }>().inviteUrl);
    await post(a.app, '/auth/accept-invite/current-user', { token }, a.owner.cookie);

    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) {
      await post(a.app, '/auth/sign-in', { email: a.email, password: 'wrong-password-000' });
    }
    const expected = [
      ...Array<string>(MAX_FAILED_ATTEMPTS).fill('auth.sign_in_failed'),
      'auth.locked',
    ];
    expect((await auditedActionsIn(a.orgId)).slice(-expected.length)).toEqual(expected);
    expect((await auditedActionsIn(b.orgId)).slice(-expected.length)).toEqual(expected);
  });
});

describe('deactivation', () => {
  it('ends the member’s session at once', async () => {
    const { app, clock, owner } = await ownerOfNewOrganisation('deactivate');
    const counsellorEmail = emailFor('deactivate-counsellor');
    const invite = await post(
      app,
      '/members/invite',
      { email: counsellorEmail, name: 'Synthetic Counsellor', role: 'counsellor', branchIds: [] },
      owner.cookie,
    );
    const { memberId, inviteUrl } = invite.json<{ memberId: string; inviteUrl: string }>();
    clock.nextTotpStep();
    const counsellor = await acceptAndEnrol(app, clock, inviteUrl);
    expect((await get(app, '/auth/session', counsellor.cookie)).json()).toMatchObject({
      role: 'counsellor',
    });

    const deactivated = await post(app, `/members/${memberId}/deactivate`, undefined, owner.cookie);
    expect(deactivated.json()).toEqual({ memberId });

    expect((await get(app, '/auth/session', counsellor.cookie)).statusCode).toBe(401);
    const tokenHash = hashToken(counsellor.cookie.split('=')[1] ?? '');
    const stored = await db.global.session.findUnique({
      where: { tokenHash },
      select: { revokedAt: true },
    });
    expect(stored?.revokedAt).toBeInstanceOf(Date);
  });
});
