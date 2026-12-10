import { describe, expect, it, vi } from 'vitest';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  RECORD,
  supportInOrg,
  type Fake,
} from '../../test/route-contract';
import { supportAccessRoutes } from './support-access.routes';

const NOW = new Date('2026-12-09T10:00:00Z');
const LATER = new Date(NOW.getTime() + 60 * 60_000);
const MINUTE = 60_000;
const revokeSupportSessions = vi.fn().mockResolvedValue(1);
const routes = supportAccessRoutes({ clock: () => NOW, revokeSupportSessions });

function withRequest(fake: Fake, overrides: Record<string, unknown> = {}): Fake {
  fake.tenant.supportAccessRequest?.findUnique?.mockResolvedValue({
    id: RECORD,
    status: 'requested',
    durationMinutes: 90,
    accessEndsAt: null,
    ...overrides,
  });
  return fake;
}

const post = (fake: Fake, verb: string, actor = actorAs('owner')) =>
  call(routes, fake, actor, { method: 'POST', url: `/support-access-requests/${RECORD}/${verb}` });

describeRouteContracts(routes, [
  {
    name: 'GET /support-access-requests',
    method: 'GET',
    url: '/support-access-requests',
    action: 'support_access.read',
    invalid: { url: '/support-access-requests?limit=SYNTH-LIMIT', echo: 'SYNTH-LIMIT' },
  },
  ...['approve', 'deny', 'end'].map((verb) => ({
    name: `POST /support-access-requests/:requestId/${verb}`,
    method: 'POST' as const,
    url: `/support-access-requests/${RECORD}/${verb}`,
    action: 'support_access.decide' as const,
    invalid: { url: `/support-access-requests/SYNTH-ID/${verb}`, echo: 'SYNTH-ID' },
    readsRecord: true,
  })),
]);

describe('GET /support-access-requests', () => {
  it('shows each request’s state now and who decided, never which of our staff asked', async () => {
    const fake = fakeWithMember();
    fake.tenant.supportAccessRequest?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        reason: 'Owner asked why the checklist is empty',
        durationMinutes: 60,
        requestedAt: NOW,
        status: 'approved',
        decidedByMemberId: ME,
        decidedAt: NOW,
        accessEndsAt: NOW,
        endedAt: null,
        endedBy: null,
        requestedByStaffId: 'must not be sent',
      },
    ]);
    fake.tenant.membership?.findMany?.mockResolvedValue([
      { id: ME, displayName: 'Synthetic Owner' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/support-access-requests',
    });
    expect(response.json()).toEqual({
      items: [
        {
          id: RECORD,
          reason: 'Owner asked why the checklist is empty',
          durationMinutes: 60,
          requestedAt: NOW.toISOString(),
          state: 'expired',
          decidedBy: { id: ME, name: 'Synthetic Owner' },
          decidedAt: NOW.toISOString(),
          accessEndsAt: NOW.toISOString(),
          endedAt: null,
          endedBy: null,
        },
      ],
      nextCursor: null,
    });
    expect(response.body).not.toContain('must not be sent');
  });
});

describe('POST /support-access-requests/:requestId/approve', () => {
  it('approves a waiting request from now for its length, and audits it', async () => {
    const fake = withRequest(fakeWithMember());
    const response = await post(fake, 'approve');
    expect(response.json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.supportAccessRequest?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, status: 'requested' },
      data: {
        status: 'approved',
        decidedByMemberId: ME,
        decidedAt: NOW,
        accessEndsAt: new Date(NOW.getTime() + 90 * MINUTE),
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['support.approve']);
  });

  it.each(['approved', 'denied', 'ended'])('refuses a request already %s', async (status) => {
    const fake = withRequest(fakeWithMember(), { status });
    const response = await post(fake, 'approve');
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.supportAccessRequest?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses when support withdrew it a moment earlier', async () => {
    const fake = withRequest(fakeWithMember());
    fake.tenant.supportAccessRequest?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await post(fake, 'approve');
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('runs while the organisation is suspended', async () => {
    const fake = withRequest(fakeWithMember());
    const response = await call(
      routes,
      fake,
      { ...actorAs('owner'), kind: 'member', organisationStatus: 'suspended' },
      { method: 'POST', url: `/support-access-requests/${RECORD}/approve` },
    );
    expect(response.statusCode).toBe(200);
  });

  it('refuses Admissions OS support approving its own access', async () => {
    const fake = withRequest(fakeWithMember());
    const response = await post(fake, 'approve', supportInOrg());
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(fake.tenant.supportAccessRequest?.updateMany).not.toHaveBeenCalled();
  });
});

describe('POST /support-access-requests/:requestId/deny', () => {
  it('denies a waiting request and audits it', async () => {
    const fake = withRequest(fakeWithMember());
    const response = await post(fake, 'deny');
    expect(response.json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.supportAccessRequest?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, status: 'requested' },
      data: { status: 'denied', decidedByMemberId: ME, decidedAt: NOW },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['support.deny']);
  });
});

describe('POST /support-access-requests/:requestId/end', () => {
  it('ends active access, ends its sessions now, and audits it', async () => {
    const fake = withRequest(fakeWithMember(), { status: 'approved', accessEndsAt: LATER });
    revokeSupportSessions.mockClear();
    const response = await post(fake, 'end');
    expect(response.json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.supportAccessRequest?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, status: 'approved', accessEndsAt: { gt: NOW } },
      data: { status: 'ended', endedAt: NOW, endedBy: 'member' },
    });
    expect(revokeSupportSessions).toHaveBeenCalledWith(RECORD);
    expect(auditActionsOf(fake.tenant)).toEqual(['support.end']);
  });

  it.each([
    ['waiting', { status: 'requested' }],
    ['denied', { status: 'denied' }],
    ['ended', { status: 'ended', accessEndsAt: LATER }],
    ['run out', { status: 'approved', accessEndsAt: NOW }],
  ])('refuses access that is %s, and ends no session', async (_case, overrides) => {
    const fake = withRequest(fakeWithMember(), overrides);
    revokeSupportSessions.mockClear();
    const response = await post(fake, 'end');
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(revokeSupportSessions).not.toHaveBeenCalled();
  });
});
