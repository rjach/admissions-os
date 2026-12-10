import { SUPPORT_CODE_ALPHABET } from '@aos/shared';
import { describe, expect, it, vi } from 'vitest';
import { PLATFORM_SUPPORT_ACTOR_ID } from '../audit/audit';
import { currentContext } from '../context';
import type { Database } from '../db/database';
import {
  issueSupportHandoff,
  MAX_HANDOFF_ATTEMPTS,
  revokeSupportSessions,
  startSupportSession,
  SUPPORT_HANDOFF_LIFETIME_MS,
} from './support-session';
import { hashToken } from './tokens';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const REQUEST = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const STAFF = 'cccccccccccccccccccccccc';
const OTHER_STAFF = 'dddddddddddddddddddddddd';
const HANDOFF = 'eeeeeeeeeeeeeeeeeeeeeeee';
const NOW = new Date('2026-12-09T10:00:00Z');
const ACCESS_ENDS_AT = new Date(NOW.getTime() + 60 * 60_000);
const CODE = 'ABCD-EFGH-JKMN';
const CODE_PATTERN = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;
const handoff = { orgId: ORG, supportAccessRequestId: REQUEST, platformStaffId: STAFF };
const context = { now: NOW, requestId: 'request-1' };

interface FakeOptions {
  /** The session the browser's cookie already names, if any. */
  current?: Record<string, unknown> | null;
  pending?: Record<string, unknown> | null;
  request?: Record<string, unknown> | null;
  claimed?: boolean;
  started?: boolean;
  clashes?: number;
}

function fakeDatabase(options: FakeOptions = {}) {
  const pending =
    options.pending === undefined
      ? {
          id: HANDOFF,
          activeOrgId: ORG,
          supportAccessRequestId: REQUEST,
          platformStaffId: STAFF,
          handoffCodeHash: hashToken('ABCDEFGHJKMN'),
        }
      : options.pending;
  const request =
    options.request === undefined
      ? { status: 'approved', accessEndsAt: ACCESS_ENDS_AT, requestedByStaffId: STAFF }
      : options.request;
  let clashesLeft = options.clashes ?? 0;
  const findFirst = vi.fn((args: { select: Record<string, boolean> }) => {
    // Issue looks for a clash with select { id }; start looks for the pending handoff.
    if (Object.keys(args.select).length === 1) {
      if (clashesLeft === 0) return Promise.resolve(null);
      clashesLeft -= 1;
      return Promise.resolve({ id: 'clash' });
    }
    return Promise.resolve(pending);
  });
  const updateMany = vi.fn((args: { data: Record<string, unknown> }) => {
    if ('handoffFailedCount' in args.data) {
      return Promise.resolve({ count: options.claimed === false ? 0 : 1 });
    }
    if ('tokenHash' in args.data) {
      return Promise.resolve({ count: options.started === false ? 0 : 1 });
    }
    return Promise.resolve({ count: 1 });
  });
  const create = vi.fn().mockResolvedValue({ id: HANDOFF });
  const findUnique = vi.fn().mockResolvedValue(options.current ?? null);
  const requestOrgSeen: (string | undefined)[] = [];
  const findRequest = vi.fn(() => {
    requestOrgSeen.push(currentContext()?.actor?.orgId);
    return Promise.resolve(request);
  });
  const auditCreate = vi.fn().mockResolvedValue({ id: 'audit-1' });
  const tenantTransaction = { auditEvent: { create: auditCreate } };
  const adminAuditCreate = vi.fn().mockResolvedValue({ id: 'admin-audit-1' });
  const db = {
    global: { session: { findFirst, findUnique, updateMany, create } },
    tenant: {
      supportAccessRequest: { findUnique: findRequest },
      $transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) => work(tenantTransaction)),
    },
    admin: { platformAuditEvent: { create: adminAuditCreate } },
  } as unknown as Database;
  return {
    db,
    findFirst,
    updateMany,
    create,
    findRequest,
    requestOrgSeen,
    auditCreate,
    adminAuditCreate,
  };
}

const dataOf = (mock: ReturnType<typeof vi.fn>, index = 0) =>
  (mock.mock.calls[index]?.[0] as { data: Record<string, unknown> }).data;

describe('issueSupportHandoff', () => {
  it('returns a readable code from the unambiguous alphabet that works for two minutes', async () => {
    const { db } = fakeDatabase();
    const issued = await issueSupportHandoff(db.global, handoff, NOW);
    expect(issued.code).toMatch(CODE_PATTERN);
    for (const character of issued.code.replaceAll('-', '')) {
      expect(SUPPORT_CODE_ALPHABET).toContain(character);
    }
    expect(issued.expiresAt).toEqual(new Date(NOW.getTime() + SUPPORT_HANDOFF_LIFETIME_MS));
    expect(SUPPORT_HANDOFF_LIFETIME_MS).toBe(2 * 60_000);
  });

  it('stores the hash of the code, never the code, bound to the request and the staff member', async () => {
    const { db, create } = fakeDatabase();
    const issued = await issueSupportHandoff(db.global, handoff, NOW);
    const data = dataOf(create);
    const plain = issued.code.replaceAll('-', '');
    expect(data).toMatchObject({
      userId: PLATFORM_SUPPORT_ACTOR_ID,
      activeOrgId: ORG,
      supportAccessRequestId: REQUEST,
      platformStaffId: STAFF,
      handoffSelector: plain.slice(0, 4),
      handoffCodeHash: hashToken(plain),
      handoffFailedCount: 0,
      expiresAt: issued.expiresAt,
    });
    expect(JSON.stringify(create.mock.calls)).not.toContain(plain);
    expect(data).not.toHaveProperty('twoFactorVerifiedAt');
  });

  it('ends any earlier code for the same request first', async () => {
    const { db, updateMany } = fakeDatabase();
    await issueSupportHandoff(db.global, handoff, NOW);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([{ supportAccessRequestId: REQUEST }]) as unknown,
        }) as unknown,
        data: { revokedAt: NOW },
      }),
    );
  });

  it('draws a new code when the first four characters clash with a live handoff', async () => {
    const { db, create } = fakeDatabase({ clashes: 2 });
    await issueSupportHandoff(db.global, handoff, NOW);
    expect(create).toHaveBeenCalledOnce();
  });

  it('gives up with unavailable after three clashes', async () => {
    const { db, create } = fakeDatabase({ clashes: 3 });
    await expect(issueSupportHandoff(db.global, handoff, NOW)).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('startSupportSession', () => {
  it('starts a session that ends when access ends, and audits it on both sides', async () => {
    const { db, updateMany, auditCreate, adminAuditCreate, requestOrgSeen } = fakeDatabase();
    const started = await startSupportSession(db, CODE, context);
    expect(started.accessEndsAt).toEqual(ACCESS_ENDS_AT);
    const write = updateMany.mock.calls
      .map((call) => call[0].data)
      .find((data) => 'tokenHash' in data);
    expect(write).toMatchObject({
      tokenHash: hashToken(started.token),
      twoFactorVerifiedAt: NOW,
      expiresAt: ACCESS_ENDS_AT,
      handoffCodeHash: null,
      handoffSelector: null,
    });
    expect(requestOrgSeen).toEqual([ORG]);
    expect(dataOf(auditCreate)).toMatchObject({
      orgId: ORG,
      actorUserId: PLATFORM_SUPPORT_ACTOR_ID,
      actorKind: 'platform_support',
      action: 'support.session_open',
      resourceType: 'support_access_request',
      resourceId: REQUEST,
    });
    expect(dataOf(adminAuditCreate)).toMatchObject({
      staffId: STAFF,
      action: 'support.session_open',
      targetType: 'organisation',
      targetId: ORG,
    });
    expect(JSON.stringify(auditCreate.mock.calls)).not.toContain(STAFF);
  });

  it('accepts the code in lower case and without hyphens', async () => {
    const { db } = fakeDatabase();
    await expect(startSupportSession(db, 'abcdefghjkmn', context)).resolves.toMatchObject({
      accessEndsAt: ACCESS_ENDS_AT,
    });
  });

  it('looks the handoff up by the first four characters only', async () => {
    const { db, findFirst } = fakeDatabase();
    await startSupportSession(db, CODE, context);
    expect(JSON.stringify(findFirst.mock.calls[0])).toContain('"handoffSelector":"ABCD"');
    expect(JSON.stringify(findFirst.mock.calls[0])).not.toContain('EFGH');
  });

  it('refuses a code no live handoff starts with: unknown, expired, used or ended', async () => {
    const { db, updateMany } = fakeDatabase({ pending: null });
    await expect(startSupportSession(db, CODE, context)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('claims an attempt before checking, and refuses a wrong code without starting', async () => {
    const { db, updateMany, auditCreate } = fakeDatabase();
    await expect(startSupportSession(db, 'ABCD-EFGH-JKMP', context)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(dataOf(updateMany)).toEqual({ handoffFailedCount: { increment: 1 } });
    expect(
      updateMany.mock.calls.some((call) => 'tokenHash' in (call[0] as { data: object }).data),
    ).toBe(false);
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it(`ends the handoff once ${String(MAX_HANDOFF_ATTEMPTS)} attempts are used, even for the right code`, async () => {
    const { db, updateMany } = fakeDatabase({ claimed: false });
    await expect(startSupportSession(db, CODE, context)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: HANDOFF }, data: { revokedAt: NOW } });
  });

  it('refuses a code already used by a request a moment earlier', async () => {
    const { db, auditCreate } = fakeDatabase({ started: false });
    await expect(startSupportSession(db, CODE, context)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it.each([
    ['ended', { status: 'ended', accessEndsAt: ACCESS_ENDS_AT, requestedByStaffId: STAFF }],
    ['denied', { status: 'denied', accessEndsAt: null, requestedByStaffId: STAFF }],
    ['past its end', { status: 'approved', accessEndsAt: NOW, requestedByStaffId: STAFF }],
    [
      'asked for by another staff member',
      { status: 'approved', accessEndsAt: ACCESS_ENDS_AT, requestedByStaffId: OTHER_STAFF },
    ],
    ['gone', null],
  ])('refuses the right code when the request is %s, and ends the handoff', async (_c, request) => {
    const { db, updateMany } = fakeDatabase({ request });
    await expect(startSupportSession(db, CODE, context)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: HANDOFF }, data: { revokedAt: NOW } });
  });
});

describe('startSupportSession with a session already in the browser', () => {
  const MEMBER_TOKEN = 'synthetic-member-token';
  const liveSession = (fields: Record<string, unknown>) => ({
    id: 'ffffffffffffffffffffffff',
    userId: 'abababababababababababab',
    activeOrgId: ORG,
    twoFactorVerifiedAt: NOW,
    enrolmentStartedAt: null,
    lastSeenAt: NOW,
    expiresAt: ACCESS_ENDS_AT,
    revokedAt: null,
    supportAccessRequestId: null,
    platformStaffId: null,
    ...fields,
  });

  it('refuses while a member is signed in, without trying the code or replacing the session', async () => {
    const { db, updateMany, findFirst } = fakeDatabase({ current: liveSession({}) });
    await expect(
      startSupportSession(db, CODE, { ...context, currentToken: MEMBER_TOKEN }),
    ).rejects.toMatchObject({ code: 'member_session_active' });
    expect(findFirst).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['an earlier support session', { supportAccessRequestId: REQUEST, platformStaffId: STAFF }],
    ['a member session that ended', { revokedAt: NOW }],
    ['a sign-in still waiting for two-factor', { twoFactorVerifiedAt: null }],
  ])('starts as usual over %s', async (_case, fields) => {
    const { db } = fakeDatabase({ current: liveSession(fields) });
    await expect(
      startSupportSession(db, CODE, { ...context, currentToken: MEMBER_TOKEN }),
    ).resolves.toMatchObject({ accessEndsAt: ACCESS_ENDS_AT });
  });
});

describe('revokeSupportSessions', () => {
  it('ends every live session of the request', async () => {
    const { db, updateMany } = fakeDatabase();
    await revokeSupportSessions(db.global, REQUEST, NOW);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        supportAccessRequestId: REQUEST,
        OR: [{ revokedAt: { isSet: false } }, { revokedAt: null }],
      },
      data: { revokedAt: NOW },
    });
  });
});
