import type { FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { currentContext } from '../context';
import type { Database } from '../db/database';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../audit/audit';
import {
  createSessionResolver,
  idleTimeoutMsFor,
  sessionIsUsable,
  STAFF_IDLE_TIMEOUT_MS,
} from './session';
import { SECURE_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from './session-cookie';
import { hashToken } from './tokens';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const USER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const TOKEN = 'synthetic-session-token';
const NOW = new Date('2026-12-06T10:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function storedSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cccccccccccccccccccccccc',
    userId: USER,
    activeOrgId: ORG,
    twoFactorVerifiedAt: new Date(NOW.getTime() - HOUR),
    enrolmentStartedAt: null,
    lastSeenAt: new Date(NOW.getTime() - 5 * MINUTE),
    expiresAt: new Date(NOW.getTime() + 24 * HOUR),
    revokedAt: null,
    ...overrides,
  };
}

function fakeDatabase(
  session: unknown,
  membership: unknown,
  organisation: unknown = { status: 'active' },
  profile: unknown = null,
) {
  const membershipOrgSeen: (string | undefined)[] = [];
  const profileOrgSeen: (string | undefined)[] = [];
  const findProfile = vi.fn(() => {
    profileOrgSeen.push(currentContext()?.actor?.orgId);
    return Promise.resolve(profile);
  });
  const findUnique = vi.fn().mockResolvedValue(session);
  const update = vi.fn().mockResolvedValue({});
  const findOrganisation = vi.fn().mockResolvedValue(organisation);
  const findFirst = vi.fn(() => {
    membershipOrgSeen.push(currentContext()?.actor?.orgId);
    return Promise.resolve(membership);
  });
  const db = {
    global: { session: { findUnique, update }, organisation: { findUnique: findOrganisation } },
    tenant: { membership: { findFirst }, organisationProfile: { findFirst: findProfile } },
  } as unknown as Database;
  return {
    db,
    findUnique,
    update,
    findFirst,
    findOrganisation,
    findProfile,
    membershipOrgSeen,
    profileOrgSeen,
  };
}

const activeMembership = { role: 'counsellor', branchIds: ['dddddddddddddddddddddddd'] };

function requestWith(token: string | undefined, name = SESSION_COOKIE_NAME): FastifyRequest {
  return {
    id: 'request-1',
    cookies: token === undefined ? {} : { [name]: token },
  } as unknown as FastifyRequest;
}

const clock = () => NOW;

describe('createSessionResolver', () => {
  it('returns the actor from the active membership in the session organisation', async () => {
    const { db, findUnique, membershipOrgSeen } = fakeDatabase(storedSession(), activeMembership);
    const actor = await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(actor).toEqual({
      kind: 'member',
      userId: USER,
      orgId: ORG,
      role: 'counsellor',
      branchIds: ['dddddddddddddddddddddddd'],
      organisationStatus: 'active',
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashToken(TOKEN) } }),
    );
    expect(membershipOrgSeen).toEqual([ORG]);
  });

  it('asks only for an active membership', async () => {
    const { db, findFirst } = fakeDatabase(storedSession(), activeMembership);
    await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: USER, status: 'active' } }),
    );
  });

  it('returns nobody when there is no cookie', async () => {
    const { db, findUnique } = fakeDatabase(storedSession(), activeMembership);
    expect(await createSessionResolver(db, clock, false)(requestWith(undefined))).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('returns nobody for an unknown token', async () => {
    const { db } = fakeDatabase(null, activeMembership);
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toBeNull();
  });

  it.each([
    ['revoked', { revokedAt: new Date(NOW.getTime() - MINUTE) }],
    ['past its absolute expiry', { expiresAt: NOW }],
    ['idle for 12 hours', { lastSeenAt: new Date(NOW.getTime() - STAFF_IDLE_TIMEOUT_MS) }],
    ['waiting for two-factor', { twoFactorVerifiedAt: null }],
  ])('returns nobody for a session %s', async (_case, overrides) => {
    const { db, findFirst, findOrganisation } = fakeDatabase(
      storedSession(overrides),
      activeMembership,
    );
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
    expect(findOrganisation).not.toHaveBeenCalled();
  });

  it('returns nobody when the membership is no longer active', async () => {
    const { db } = fakeDatabase(storedSession(), null);
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toBeNull();
  });

  it('carries the status of the session organisation, read by its ID', async () => {
    const { db, findOrganisation } = fakeDatabase(storedSession(), activeMembership, {
      status: 'suspended',
    });
    const actor = await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(actor).toMatchObject({ orgId: ORG, organisationStatus: 'suspended' });
    expect(findOrganisation).toHaveBeenCalledWith({
      where: { id: ORG },
      select: { status: true },
    });
  });

  it('returns nobody when the session organisation no longer exists', async () => {
    const { db } = fakeDatabase(storedSession(), activeMembership, null);
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toBeNull();
  });

  it('records activity when the last was more than a minute ago', async () => {
    const { db, update } = fakeDatabase(storedSession(), activeMembership);
    await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { lastSeenAt: NOW } }));
  });

  it('reads only the __Host- cookie when cookies are Secure', async () => {
    const { db } = fakeDatabase(storedSession(), activeMembership);
    const resolve = createSessionResolver(db, clock, true);
    expect(await resolve(requestWith(TOKEN))).toBeNull();
    expect(await resolve(requestWith(TOKEN, SECURE_SESSION_COOKIE_NAME))).toMatchObject({
      userId: USER,
    });
  });

  it('does not write on every request within the same minute', async () => {
    const recent = storedSession({ lastSeenAt: new Date(NOW.getTime() - 30_000) });
    const { db, update } = fakeDatabase(recent, activeMembership);
    await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(update).not.toHaveBeenCalled();
  });
});

describe('the organisation idle timeout', () => {
  const idleFor = (ms: number) => storedSession({ lastSeenAt: new Date(NOW.getTime() - ms) });

  it('signs out a session idle for the organisation’s shorter timeout', async () => {
    const { db } = fakeDatabase(idleFor(HOUR), activeMembership, undefined, {
      staffIdleTimeoutHours: 1,
    });
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toBeNull();
  });

  it('keeps a session one millisecond inside the organisation’s timeout', async () => {
    const { db } = fakeDatabase(idleFor(HOUR - 1), activeMembership, undefined, {
      staffIdleTimeoutHours: 1,
    });
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toMatchObject({
      userId: USER,
    });
  });

  it('does not record activity on a session it signs out', async () => {
    const { db, update } = fakeDatabase(idleFor(5 * HOUR), activeMembership, undefined, {
      staffIdleTimeoutHours: 4,
    });
    await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ['no profile', null],
    ['no timeout set', { staffIdleTimeoutHours: null }],
  ])('keeps the 12-hour default with %s', async (_case, profile) => {
    const { db } = fakeDatabase(idleFor(11 * HOUR), activeMembership, undefined, profile);
    expect(await createSessionResolver(db, clock, false)(requestWith(TOKEN))).toMatchObject({
      userId: USER,
    });
  });

  it('reads the setting inside the session organisation', async () => {
    const { db, findProfile, profileOrgSeen } = fakeDatabase(storedSession(), activeMembership);
    await createSessionResolver(db, clock, false)(requestWith(TOKEN));
    expect(profileOrgSeen).toEqual([ORG]);
    expect(findProfile).toHaveBeenCalledWith({ select: { staffIdleTimeoutHours: true } });
  });

  it.each([
    [1, HOUR],
    [4, 4 * HOUR],
    [8, 8 * HOUR],
    [12, STAFF_IDLE_TIMEOUT_MS],
    // Never longer than the default, whatever is stored.
    [24, STAFF_IDLE_TIMEOUT_MS],
    [168, STAFF_IDLE_TIMEOUT_MS],
    // Not an allowed value: the default, never zero.
    [0, STAFF_IDLE_TIMEOUT_MS],
    [-1, STAFF_IDLE_TIMEOUT_MS],
    [null, STAFF_IDLE_TIMEOUT_MS],
  ])('a stored %s hours gives %s ms', (hours, expected) => {
    expect(idleTimeoutMsFor(hours)).toBe(expected);
  });
});

describe('sessionIsUsable', () => {
  it('accepts a session one millisecond before its idle limit', () => {
    const session = storedSession({
      lastSeenAt: new Date(NOW.getTime() - STAFF_IDLE_TIMEOUT_MS + 1),
    });
    expect(sessionIsUsable(session, NOW)).toBe(true);
  });
});

describe('createSessionResolver for a support session', () => {
  const REQUEST = 'eeeeeeeeeeeeeeeeeeeeeeee';
  const STAFF = 'ffffffffffffffffffffffff';
  const ACCESS_ENDS_AT = new Date(NOW.getTime() + HOUR);

  function supportSession(overrides: Record<string, unknown> = {}) {
    return storedSession({
      userId: PLATFORM_SUPPORT_ACTOR_ID,
      supportAccessRequestId: REQUEST,
      platformStaffId: STAFF,
      expiresAt: ACCESS_ENDS_AT,
      ...overrides,
    });
  }

  function approvedRequest(overrides: Record<string, unknown> = {}) {
    return {
      status: 'approved',
      accessEndsAt: ACCESS_ENDS_AT,
      requestedByStaffId: STAFF,
      ...overrides,
    };
  }

  function supportDatabase(
    session: unknown,
    request: unknown,
    staff: unknown = { status: 'active' },
    organisation: unknown = { status: 'active' },
    profile: unknown = null,
  ) {
    const requestOrgSeen: (string | undefined)[] = [];
    const findRequest = vi.fn(() => {
      requestOrgSeen.push(currentContext()?.actor?.orgId);
      return Promise.resolve(request);
    });
    const findMembership = vi.fn().mockResolvedValue(activeMembership);
    const findStaff = vi.fn().mockResolvedValue(staff);
    const update = vi.fn().mockResolvedValue({});
    const db = {
      global: {
        session: { findUnique: vi.fn().mockResolvedValue(session), update },
        organisation: { findUnique: vi.fn().mockResolvedValue(organisation) },
      },
      tenant: {
        supportAccessRequest: { findUnique: findRequest },
        membership: { findFirst: findMembership },
        organisationProfile: { findFirst: vi.fn().mockResolvedValue(profile) },
      },
      admin: { platformStaff: { findUnique: findStaff } },
    } as unknown as Database;
    return { db, findRequest, findMembership, findStaff, update, requestOrgSeen };
  }

  const resolve = (db: Database) => createSessionResolver(db, clock, false)(requestWith(TOKEN));

  it('resolves to Admissions OS support, read as owner, while the request is approved', async () => {
    const { db, requestOrgSeen, findMembership } = supportDatabase(
      supportSession(),
      approvedRequest(),
    );
    expect(await resolve(db)).toEqual({
      kind: 'support',
      userId: PLATFORM_SUPPORT_ACTOR_ID,
      orgId: ORG,
      role: 'owner',
      branchIds: [],
      organisationStatus: 'active',
      supportAccessRequestId: REQUEST,
      accessEndsAt: ACCESS_ENDS_AT,
    });
    expect(requestOrgSeen).toEqual([ORG]);
    expect(findMembership).not.toHaveBeenCalled();
  });

  it('never carries the member of our staff who opened it', async () => {
    const { db } = supportDatabase(supportSession(), approvedRequest());
    expect(JSON.stringify(await resolve(db))).not.toContain(STAFF);
  });

  it('reads the request by its ID inside the session organisation', async () => {
    const { db, findRequest } = supportDatabase(supportSession(), approvedRequest());
    await resolve(db);
    expect(findRequest).toHaveBeenCalledWith(expect.objectContaining({ where: { id: REQUEST } }));
  });

  it('carries the status of the organisation', async () => {
    const { db } = supportDatabase(
      supportSession(),
      approvedRequest(),
      { status: 'active' },
      {
        status: 'suspended',
      },
    );
    expect(await resolve(db)).toMatchObject({ kind: 'support', organisationStatus: 'suspended' });
  });

  // The browser holding the cookie already knows it was a support session; saying it
  // ended lets the staff app send support back to the support sign-in on a fresh load.
  const ENDED = { code: 'support_session_ended' };

  it.each([
    ['ended', approvedRequest({ status: 'ended' })],
    ['denied', approvedRequest({ status: 'denied' })],
    ['still waiting for the owner', approvedRequest({ status: 'requested' })],
    ['past its end', approvedRequest({ accessEndsAt: NOW })],
    ['without an end', approvedRequest({ accessEndsAt: null })],
    ['asked for by someone else', approvedRequest({ requestedByStaffId: USER })],
    ['gone, or in another organisation', null],
  ])('says the support session ended when the request is %s', async (_case, request) => {
    const { db } = supportDatabase(supportSession(), request);
    await expect(resolve(db)).rejects.toMatchObject(ENDED);
  });

  it.each([
    ['deactivated', { status: 'deactivated' }],
    ['gone', null],
  ])('says the support session ended when our staff member is %s', async (_case, staff) => {
    const { db } = supportDatabase(supportSession(), approvedRequest(), staff);
    await expect(resolve(db)).rejects.toMatchObject(ENDED);
  });

  it('says the support session ended when the organisation no longer exists', async () => {
    const { db } = supportDatabase(supportSession(), approvedRequest(), undefined, null);
    await expect(resolve(db)).rejects.toMatchObject(ENDED);
  });

  it('says the support session ended for one without the staff member', async () => {
    const { db } = supportDatabase(supportSession({ platformStaffId: null }), approvedRequest());
    await expect(resolve(db)).rejects.toMatchObject(ENDED);
  });

  it.each([
    ['revoked', { revokedAt: new Date(NOW.getTime() - MINUTE) }],
    ['past its expiry', { expiresAt: NOW }],
    ['idle for 12 hours', { lastSeenAt: new Date(NOW.getTime() - STAFF_IDLE_TIMEOUT_MS) }],
  ])(
    'says the support session ended when it is %s, without reading the request',
    async (_c, change) => {
      const { db, findRequest } = supportDatabase(supportSession(change), approvedRequest());
      await expect(resolve(db)).rejects.toMatchObject(ENDED);
      expect(findRequest).not.toHaveBeenCalled();
    },
  );

  it('returns nobody for a handoff whose code was never used, which no browser holds', async () => {
    const { db, findRequest } = supportDatabase(
      supportSession({ twoFactorVerifiedAt: null }),
      approvedRequest(),
    );
    expect(await resolve(db)).toBeNull();
    expect(findRequest).not.toHaveBeenCalled();
  });

  it('says the support session ended after the organisation’s shorter idle timeout', async () => {
    const { db } = supportDatabase(
      supportSession({ lastSeenAt: new Date(NOW.getTime() - HOUR) }),
      approvedRequest(),
      undefined,
      undefined,
      { staffIdleTimeoutHours: 1 },
    );
    await expect(resolve(db)).rejects.toMatchObject(ENDED);
  });

  it('says nothing about support to a request without a cookie', async () => {
    const { db } = supportDatabase(supportSession({ revokedAt: NOW }), approvedRequest());
    expect(await createSessionResolver(db, clock, false)(requestWith(undefined))).toBeNull();
  });

  it('records activity like a member session', async () => {
    const { db, update } = supportDatabase(supportSession(), approvedRequest());
    await resolve(db);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { lastSeenAt: NOW } }));
  });
});
