import { MAX_EXPORT_ROWS } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  ACTOR_USER,
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  RECORD,
} from '../../test/route-contract';
import { auditRoutes } from './audit.routes';

const routes = auditRoutes();
const OCCURRED = new Date('2026-12-07T10:00:00.000Z');

describeRouteContracts(routes, [
  {
    name: 'GET /audit-events',
    method: 'GET',
    url: '/audit-events',
    action: 'audit.read',
    invalid: { url: '/audit-events?action=SYNTH-ACTION', echo: 'SYNTH-ACTION' },
  },
  {
    name: 'POST /audit-events/export',
    method: 'POST',
    url: '/audit-events/export',
    action: 'audit.export',
    body: { from: '2026-12-01', to: '2026-12-07' },
    invalid: { body: { from: '2026-12-01', orgId: 'SYNTH-ORG-000' }, echo: 'SYNTH-ORG-000' },
  },
]);

const memberEvent = {
  id: RECORD,
  action: 'student.create',
  resourceType: 'student',
  resourceId: RECORD,
  actorUserId: ACTOR_USER,
  actorKind: 'member',
  onBehalfOfUserId: null,
  occurredAt: OCCURRED,
  requestId: 'synthetic-request',
};

describe('GET /audit-events', () => {
  it('names the member who acted and returns only the event schema fields', async () => {
    const fake = fakeWithMember();
    fake.tenant.auditEvent?.findMany?.mockResolvedValue([memberEvent]);
    fake.tenant.membership?.findMany?.mockResolvedValue([
      { id: ME, userId: ACTOR_USER, displayName: 'Synthetic Person' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/audit-events',
    });
    const [event] = response.json<{ items: Record<string, unknown>[] }>().items;
    expect(event).toEqual({
      id: RECORD,
      action: 'student.create',
      resourceType: 'student',
      resourceId: RECORD,
      actorKind: 'member',
      actorUserId: ACTOR_USER,
      onBehalfOfUserId: null,
      occurredAt: OCCURRED.toISOString(),
      actor: { id: ME, name: 'Synthetic Person' },
      onBehalfOf: null,
    });
  });

  it('filters by member, action, record type and whole UTC days', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({ userId: ACTOR_USER });
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/audit-events?memberId=${ME}&action=student.create&resourceType=student&from=2026-12-01&to=2026-12-07`,
    });
    expect(fake.tenant.auditEvent?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          actorUserId: ACTOR_USER,
          // Member events are written with no actor kind; see audit.int.test.ts.
          OR: [{ actorKind: { isSet: false } }, { actorKind: null }, { actorKind: 'member' }],
          action: 'student.create',
          resourceType: 'student',
          occurredAt: {
            gte: new Date('2026-12-01T00:00:00.000Z'),
            lt: new Date('2026-12-08T00:00:00.000Z'),
          },
        },
      }),
    );
  });

  it('answers an empty page for a member it cannot load, as for another organisation', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/audit-events?memberId=${RECORD}`,
    });
    expect(response.json()).toEqual({ items: [], nextCursor: null });
    expect(fake.tenant.auditEvent?.findMany).not.toHaveBeenCalled();
  });

  it('refuses a start date after the end date', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('owner'), {
      method: 'GET',
      url: '/audit-events?from=2026-12-07&to=2026-12-01',
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});

describe('POST /audit-events/export', () => {
  it('exports the filtered log as CSV and records audit.export against the organisation', async () => {
    const fake = fakeWithMember();
    fake.tenant.auditEvent?.findMany?.mockResolvedValue([
      { ...memberEvent, actorKind: 'platform_support' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/audit-events/export',
      body: { from: '2026-12-01', to: '2026-12-07' },
    });
    const body = response.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(['csv', 'fileName', 'rowCount', 'truncated']);
    expect(body).toMatchObject({
      fileName: 'audit-log-2026-12-01-2026-12-07.csv',
      rowCount: 1,
      truncated: false,
    });
    expect(body.csv).toContain('Admissions OS support');
    expect(auditActionsOf(fake.tenant)).toEqual(['audit.export']);
    const audit = fake.tenant.auditEvent?.create?.mock.calls[0]?.[0] as {
      data: { resourceType: string; resourceId: string };
    };
    expect(audit.data).toMatchObject({ resourceType: 'organisation', resourceId: ORG });
  });

  it('keeps the first rows and says the file is truncated beyond the cap', async () => {
    const fake = fakeWithMember();
    fake.tenant.auditEvent?.findMany?.mockResolvedValue(
      Array.from({ length: MAX_EXPORT_ROWS + 1 }, () => memberEvent),
    );
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/audit-events/export',
      body: {},
    });
    expect(response.json()).toMatchObject({ rowCount: MAX_EXPORT_ROWS, truncated: true });
    expect(fake.tenant.auditEvent?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: MAX_EXPORT_ROWS + 1 }),
    );
  });
});
