import type { FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { currentContext } from '../context';
import type { Database } from '../db/database';
import { createSessionResolver, sessionIsUsable, STAFF_IDLE_TIMEOUT_MS } from './session';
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
) {
  const membershipOrgSeen: (string | undefined)[] = [];
  const findUnique = vi.fn().mockResolvedValue(session);
  const update = vi.fn().mockResolvedValue({});
  const findOrganisation = vi.fn().mockResolvedValue(organisation);
  const findFirst = vi.fn(() => {
    membershipOrgSeen.push(currentContext()?.actor?.orgId);
    return Promise.resolve(membership);
  });
  const db = {
    global: { session: { findUnique, update }, organisation: { findUnique: findOrganisation } },
    tenant: { membership: { findFirst } },
  } as unknown as Database;
  return { db, findUnique, update, findFirst, findOrganisation, membershipOrgSeen };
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

describe('sessionIsUsable', () => {
  it('accepts a session one millisecond before its idle limit', () => {
    const session = storedSession({
      lastSeenAt: new Date(NOW.getTime() - STAFF_IDLE_TIMEOUT_MS + 1),
    });
    expect(sessionIsUsable(session, NOW)).toBe(true);
  });
});
