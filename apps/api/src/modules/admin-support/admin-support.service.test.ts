import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../../platform/db/admin-client';
import {
  endSupportAccess,
  listSupportRequests,
  openSupportSession,
  requestSupportAccess,
  supportSignInUrl,
} from './admin-support.service';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const REQUEST = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const STAFF = 'cccccccccccccccccccccccc';
const OTHER_STAFF = 'dddddddddddddddddddddddd';
const NOW = new Date('2026-12-09T10:00:00Z');
const LATER = new Date(NOW.getTime() + 60 * 60_000);
const REASON = 'Owner asked why the checklist is empty';

function fakeDb(
  options: {
    organisation?: { id: string } | null;
    found?: Record<string, unknown> | null;
    ended?: number;
    rows?: Record<string, unknown>[];
  } = {},
) {
  const fakes = {
    organisation: {
      findUnique: vi
        .fn()
        .mockResolvedValue(options.organisation === undefined ? { id: ORG } : options.organisation),
    },
    supportAccessRequest: {
      findFirst: vi.fn().mockResolvedValue(options.found ?? null),
      findMany: vi.fn().mockResolvedValue(options.rows ?? []),
      create: vi.fn().mockResolvedValue({ id: REQUEST }),
      updateMany: vi.fn().mockResolvedValue({ count: options.ended ?? 1 }),
    },
  };
  return { db: fakes as unknown as AdminTransaction, fakes };
}

const approved = (overrides: Record<string, unknown> = {}) => ({
  id: REQUEST,
  status: 'approved',
  accessEndsAt: LATER,
  requestedByStaffId: STAFF,
  ...overrides,
});

describe('requestSupportAccess', () => {
  it('creates a request waiting for the owner, by the staff member asking', async () => {
    const { db, fakes } = fakeDb();
    await expect(
      requestSupportAccess(
        db,
        ORG,
        { reason: REASON, durationMinutes: 60 },
        { staffId: STAFF, now: NOW },
      ),
    ).resolves.toEqual({ organisationId: ORG, requestId: REQUEST });
    expect(fakes.supportAccessRequest.create).toHaveBeenCalledWith({
      data: {
        orgId: ORG,
        reason: REASON,
        durationMinutes: 60,
        requestedByStaffId: STAFF,
        status: 'requested',
      },
      select: { id: true },
    });
  });

  it('looks for an open request: waiting, or approved and not run out', async () => {
    const { db, fakes } = fakeDb();
    await requestSupportAccess(
      db,
      ORG,
      { reason: REASON, durationMinutes: 60 },
      { staffId: STAFF, now: NOW },
    );
    expect(fakes.supportAccessRequest.findFirst).toHaveBeenCalledWith({
      where: {
        orgId: ORG,
        OR: [{ status: 'requested' }, { status: 'approved', accessEndsAt: { gt: NOW } }],
      },
      select: { id: true },
    });
  });

  it('refuses a second open request as a conflict and creates nothing', async () => {
    const { db, fakes } = fakeDb({ found: { id: REQUEST } });
    await expect(
      requestSupportAccess(
        db,
        ORG,
        { reason: REASON, durationMinutes: 60 },
        { staffId: STAFF, now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(fakes.supportAccessRequest.create).not.toHaveBeenCalled();
  });

  it('answers not_found for an unknown organisation', async () => {
    const { db } = fakeDb({ organisation: null });
    await expect(
      requestSupportAccess(
        db,
        ORG,
        { reason: REASON, durationMinutes: 60 },
        { staffId: STAFF, now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('listSupportRequests', () => {
  const row = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    orgId: ORG,
    reason: REASON,
    durationMinutes: 30,
    requestedByStaffId: STAFF,
    requestedAt: NOW,
    status: 'approved',
    decidedAt: NOW,
    accessEndsAt: LATER,
    endedAt: null,
    endedBy: null,
    ...overrides,
  });

  it('works out the state now, and pages newest first', async () => {
    const { db, fakes } = fakeDb({
      rows: [row('3'), row('2', { accessEndsAt: NOW }), row('1', { status: 'denied' })],
    });
    const page = await listSupportRequests(db, ORG, { limit: 2 }, NOW);
    expect(page.items.map((item) => [item.id, item.state])).toEqual([
      ['3', 'active'],
      ['2', 'expired'],
    ]);
    expect(page.nextCursor).toBe('2');
    expect(fakes.supportAccessRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: ORG }, orderBy: { id: 'desc' }, take: 3 }),
    );
  });
});

describe('openSupportSession', () => {
  const issueHandoff = vi.fn().mockResolvedValue({ code: 'ABCD-EFGH-JKMN', expiresAt: LATER });
  const change = {
    organisationId: ORG,
    requestId: REQUEST,
    staffId: STAFF,
    now: NOW,
    webOrigin: 'https://app.synthetic.invalid',
  };

  it('issues a code bound to the request and the staff member who asked', async () => {
    const { db } = fakeDb({ found: approved() });
    await expect(openSupportSession(db, issueHandoff, change)).resolves.toEqual({
      organisationId: ORG,
      requestId: REQUEST,
      code: 'ABCD-EFGH-JKMN',
      expiresAt: LATER.toISOString(),
      signInUrl: 'https://app.synthetic.invalid/support/sign-in',
    });
    expect(issueHandoff).toHaveBeenCalledWith({
      orgId: ORG,
      supportAccessRequestId: REQUEST,
      platformStaffId: STAFF,
    });
  });

  it('refuses another staff member, even one with the same role', async () => {
    const { db } = fakeDb({ found: approved({ requestedByStaffId: OTHER_STAFF }) });
    issueHandoff.mockClear();
    await expect(openSupportSession(db, issueHandoff, change)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(issueHandoff).not.toHaveBeenCalled();
  });

  it.each([
    ['waiting for the owner', { status: 'requested', accessEndsAt: null }],
    ['denied', { status: 'denied', accessEndsAt: null }],
    ['ended', { status: 'ended' }],
    ['past its end', { accessEndsAt: NOW }],
  ])('refuses a request %s as a conflict', async (_case, overrides) => {
    const { db } = fakeDb({ found: approved(overrides) });
    issueHandoff.mockClear();
    await expect(openSupportSession(db, issueHandoff, change)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(issueHandoff).not.toHaveBeenCalled();
  });

  it('answers not_found for a request of another organisation', async () => {
    const { db, fakes } = fakeDb({ found: null });
    await expect(openSupportSession(db, issueHandoff, change)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(fakes.supportAccessRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: REQUEST, orgId: ORG } }),
    );
  });
});

describe('supportSignInUrl', () => {
  it.each([
    ['https://app.synthetic.invalid', 'https://app.synthetic.invalid/support/sign-in'],
    ['https://app.synthetic.invalid/', 'https://app.synthetic.invalid/support/sign-in'],
    ['http://localhost:5173', 'http://localhost:5173/support/sign-in'],
  ])('builds the sign-in address from the origin %s', (origin, url) => {
    expect(supportSignInUrl(origin)).toBe(url);
  });
});

describe('endSupportAccess', () => {
  const change = { organisationId: ORG, requestId: REQUEST, now: NOW };

  it('ends an open request, by support, and ends its sessions', async () => {
    const { db, fakes } = fakeDb({ found: approved() });
    const revoke = vi.fn().mockResolvedValue(1);
    await expect(endSupportAccess(db, revoke, change)).resolves.toEqual({
      organisationId: ORG,
      requestId: REQUEST,
    });
    expect(fakes.supportAccessRequest.updateMany).toHaveBeenCalledWith({
      where: {
        id: REQUEST,
        orgId: ORG,
        OR: [{ status: 'requested' }, { status: 'approved', accessEndsAt: { gt: NOW } }],
      },
      data: { status: 'ended', endedAt: NOW, endedBy: 'support' },
    });
    expect(revoke).toHaveBeenCalledWith(REQUEST);
  });

  it('refuses a request no longer open as a conflict and ends no session', async () => {
    const { db } = fakeDb({ found: approved({ status: 'denied' }), ended: 0 });
    const revoke = vi.fn();
    await expect(endSupportAccess(db, revoke, change)).rejects.toMatchObject({ code: 'conflict' });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('answers not_found for an unknown request', async () => {
    const { db } = fakeDb({ found: null });
    await expect(endSupportAccess(db, vi.fn(), change)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
