import { ORGANISATION_EXPORT_LINK_SECONDS, RETENTION_SCHEDULE } from '@aos/shared';
import { describe, expect, it, vi } from 'vitest';
import { MAX_DOWNLOAD_LINK_SECONDS } from '../../platform/storage/storage';
import { createFakeStorage } from '../../test/fake-storage';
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
  supportInOrg,
  type Fake,
} from '../../test/route-contract';
import { organisationDataRoutes } from './organisation-data.routes';

const NOW = new Date('2026-12-10T10:00:00Z');
const DUE = new Date('2027-01-09T10:00:00Z');
const LATER = new Date('2026-12-17T10:00:00Z');
const EXPORT_KEY = `org/${ORG}/exports/${RECORD}`;
const ORGANISATION_NAME = 'Synthetic Consultancy Pvt Ltd';

function setUp() {
  const storage = createFakeStorage();
  const alerts = { warn: vi.fn() };
  const routes = organisationDataRoutes({ clock: () => NOW, storage: storage.storage, alerts });
  return { storage, alerts, routes };
}

const { routes } = setUp();
const suspendedOwner = () => ({
  ...actorAs('owner'),
  kind: 'member' as const,
  organisationStatus: 'suspended' as const,
});

function withExport(fake: Fake, overrides: Record<string, unknown> = {}): Fake {
  fake.tenant.organisationDataRequest?.findUnique?.mockResolvedValue({
    id: RECORD,
    kind: 'export',
    status: 'ready',
    exportStorageKey: EXPORT_KEY,
    exportExpiresAt: LATER,
    ...overrides,
  });
  return fake;
}

function withOrganisationName(fake: Fake): Fake {
  fake.directory.organisation.findUnique?.mockResolvedValue({ name: ORGANISATION_NAME });
  return fake;
}

describeRouteContracts(routes, [
  {
    name: 'GET /settings/security',
    method: 'GET',
    url: '/settings/security',
    action: 'security_settings.read',
  },
  {
    name: 'PUT /settings/security',
    method: 'PUT',
    url: '/settings/security',
    action: 'security_settings.update',
    body: { staffIdleTimeoutHours: 8, allowedEmailDomains: [] },
    invalid: {
      body: { staffIdleTimeoutHours: 8, allowedEmailDomains: ['synth-echo@synthetic.invalid'] },
      echo: 'synth-echo',
    },
  },
  {
    name: 'GET /retention-schedule',
    method: 'GET',
    url: '/retention-schedule',
    action: 'retention.read',
  },
  {
    name: 'GET /organisation-data-requests',
    method: 'GET',
    url: '/organisation-data-requests',
    action: 'organisation_data_request.read',
    invalid: { url: '/organisation-data-requests?limit=SYNTH-LIMIT', echo: 'SYNTH-LIMIT' },
  },
  {
    name: 'POST /organisation-data-requests/export',
    method: 'POST',
    url: '/organisation-data-requests/export',
    action: 'organisation.export',
  },
  {
    name: 'POST /organisation-data-requests/:requestId/download',
    method: 'POST',
    url: `/organisation-data-requests/${RECORD}/download`,
    action: 'organisation.export',
    invalid: { url: '/organisation-data-requests/SYNTH-ID/download', echo: 'SYNTH-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /organisation-data-requests/deletion',
    method: 'POST',
    url: '/organisation-data-requests/deletion',
    action: 'organisation.deletion_request',
    body: { confirmOrganisationName: ORGANISATION_NAME },
    invalid: {
      body: { confirmOrganisationName: ORGANISATION_NAME, note: 'SYNTH-EXTRA' },
      echo: 'SYNTH-EXTRA',
    },
  },
  {
    name: 'POST /organisation-data-requests/:requestId/withdraw',
    method: 'POST',
    url: `/organisation-data-requests/${RECORD}/withdraw`,
    action: 'organisation.deletion_request',
    invalid: { url: '/organisation-data-requests/SYNTH-ID/withdraw', echo: 'SYNTH-ID' },
    readsRecord: true,
  },
]);

describe('GET /settings/security', () => {
  it('reports two-factor as always required, the settings and the open request counts', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      staffIdleTimeoutHours: 4,
      allowedEmailDomains: ['consultancy.synthetic.invalid'],
      legalName: 'must not be sent',
    });
    fake.tenant.dataRequest?.count?.mockResolvedValue(2);
    fake.tenant.organisationDataRequest?.count?.mockResolvedValue(1);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/settings/security',
    });
    expect(response.json()).toEqual({
      twoFactorRequired: true,
      staffIdleTimeoutHours: 4,
      defaultStaffIdleTimeoutHours: 12,
      allowedEmailDomains: ['consultancy.synthetic.invalid'],
      openStudentDataRequests: 2,
      openOrganisationDataRequests: 1,
    });
    expect(fake.tenant.dataRequest?.count).toHaveBeenCalledWith({ where: { status: 'open' } });
    expect(fake.tenant.organisationDataRequest?.count).toHaveBeenCalledWith({
      where: { status: { in: ['requested', 'in_progress'] } },
    });
  });

  it('shows the 12-hour default and no domains before the owner sets anything', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('owner'), {
      method: 'GET',
      url: '/settings/security',
    });
    expect(response.json()).toMatchObject({ staffIdleTimeoutHours: 12, allowedEmailDomains: [] });
  });
});

describe('PUT /settings/security', () => {
  const put = (fake: Fake, body: unknown, actor = actorAs('owner')) =>
    call(routes, fake, actor, { method: 'PUT', url: '/settings/security', body });

  it('replaces the settings on the existing profile and audits it', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({ id: RECORD });
    const response = await put(fake, {
      staffIdleTimeoutHours: 1,
      allowedEmailDomains: ['Consultancy.Synthetic.Invalid'],
    });
    expect(response.json()).toEqual({ organisationId: ORG });
    expect(fake.tenant.organisationProfile?.update).toHaveBeenCalledWith({
      where: { id: RECORD },
      data: { staffIdleTimeoutHours: 1, allowedEmailDomains: ['consultancy.synthetic.invalid'] },
      select: { id: true },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['security_settings.update']);
  });

  it('creates the profile in the organisation when there is none', async () => {
    const fake = fakeWithMember();
    await put(fake, { staffIdleTimeoutHours: 8, allowedEmailDomains: [] });
    expect(fake.tenant.organisationProfile?.create).toHaveBeenCalledWith({
      data: { staffIdleTimeoutHours: 8, allowedEmailDomains: [], orgId: ORG },
      select: { id: true },
    });
  });

  it.each([24, 168, 0, 2])(
    'refuses an idle timeout of %s hours and changes nothing',
    async (hours) => {
      const fake = fakeWithMember();
      const response = await put(fake, { staffIdleTimeoutHours: hours, allowedEmailDomains: [] });
      expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
      expect(fake.tenant.organisationProfile?.update).not.toHaveBeenCalled();
      expect(fake.tenant.organisationProfile?.create).not.toHaveBeenCalled();
    },
  );

  it('refuses a free email provider with invalid_input on the domain, changing nothing', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({ id: RECORD });
    const response = await put(fake, {
      staffIdleTimeoutHours: 8,
      allowedEmailDomains: ['consultancy.synthetic.invalid', 'Gmail.com'],
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.allowedEmailDomains.1' }] },
    });
    expect(response.body).not.toContain('Gmail.com');
    expect(fake.tenant.organisationProfile?.update).not.toHaveBeenCalled();
    expect(fake.tenant.organisationProfile?.create).not.toHaveBeenCalled();
  });

  it('runs while the organisation is suspended: it only protects the organisation', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({ id: RECORD });
    const response = await put(
      fake,
      { staffIdleTimeoutHours: 1, allowedEmailDomains: [] },
      suspendedOwner(),
    );
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['security_settings.update']);
  });

  it('refuses Admissions OS support', async () => {
    const fake = fakeWithMember();
    const response = await put(
      fake,
      { staffIdleTimeoutHours: 8, allowedEmailDomains: [] },
      supportInOrg(),
    );
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
  });
});

describe('GET /retention-schedule', () => {
  it('returns the schedule as data, with its source, not enforced and not editable', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('branch_manager'), {
      method: 'GET',
      url: '/retention-schedule',
    });
    expect(response.json()).toEqual({
      source: expect.stringContaining('Admissions OS retention schedule') as unknown,
      enforced: false,
      editable: false,
      rows: RETENTION_SCHEDULE,
    });
  });

  it('keeps internal references out of what the owner reads', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('owner'), {
      method: 'GET',
      url: '/retention-schedule',
    });
    expect(response.body).not.toMatch(/docs\/|\.md\b/);
  });
});

describe('GET /organisation-data-requests', () => {
  it('lists requests newest first with who asked, overdue, and a ready export’s file', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationDataRequest?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        kind: 'export',
        status: 'ready',
        requestedByMemberId: ME,
        requestedAt: NOW,
        dueAt: DUE,
        exportBytes: 2048,
        exportReadyAt: NOW,
        exportExpiresAt: LATER,
        failureCode: null,
        withdrawnAt: null,
        exportStorageKey: 'must not be sent',
      },
      {
        id: 'dddddddddddddddddddddddd',
        kind: 'deletion',
        status: 'requested',
        requestedByMemberId: ME,
        requestedAt: new Date('2026-10-01T00:00:00Z'),
        dueAt: new Date('2026-10-31T00:00:00Z'),
        exportBytes: null,
        exportReadyAt: null,
        exportExpiresAt: null,
        failureCode: null,
        withdrawnAt: null,
      },
    ]);
    fake.tenant.membership?.findMany?.mockResolvedValue([
      { id: ME, displayName: 'Synthetic Owner' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/organisation-data-requests',
    });
    expect(response.json()).toEqual({
      items: [
        {
          id: RECORD,
          kind: 'export',
          status: 'ready',
          requestedBy: { id: ME, name: 'Synthetic Owner' },
          requestedAt: NOW.toISOString(),
          dueAt: DUE.toISOString(),
          overdue: false,
          exportFile: { bytes: 2048, readyAt: NOW.toISOString(), expiresAt: LATER.toISOString() },
          includesSealedValues: false,
          failureCode: null,
          withdrawnAt: null,
        },
        {
          id: 'dddddddddddddddddddddddd',
          kind: 'deletion',
          status: 'requested',
          requestedBy: { id: ME, name: 'Synthetic Owner' },
          requestedAt: '2026-10-01T00:00:00.000Z',
          dueAt: '2026-10-31T00:00:00.000Z',
          overdue: true,
          exportFile: null,
          includesSealedValues: false,
          failureCode: null,
          withdrawnAt: null,
        },
      ],
      nextCursor: null,
    });
    expect(response.body).not.toContain('must not be sent');
  });
});

describe('POST /organisation-data-requests/export', () => {
  const post = (fake: Fake, actor: Parameters<typeof call>[2] = actorAs('owner')) => {
    const context = setUp();
    return {
      context,
      response: call(context.routes, fake, actor, {
        method: 'POST',
        url: '/organisation-data-requests/export',
      }),
    };
  };

  function fakeForExport(): Fake {
    const fake = fakeWithMember();
    fake.tenant.organisationDataRequest?.create?.mockResolvedValue({ id: RECORD });
    fake.tenant.job?.create?.mockResolvedValue({ id: 'cccccccccccccccccccccccd' });
    return fake;
  }

  it('records the request due in 30 days, queues the export job, audits and alerts', async () => {
    const fake = fakeForExport();
    const { context, response } = post(fake);
    expect((await response).json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.organisationDataRequest?.create).toHaveBeenCalledWith({
      data: {
        orgId: ORG,
        kind: 'export',
        status: 'requested',
        requestedByMemberId: ME,
        requestedAt: NOW,
        dueAt: DUE,
        includeSealedValues: false,
      },
      select: { id: true },
    });
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          kind: 'organisation.export',
          payload: { organisationDataRequestId: RECORD },
          enqueuedByUserId: ACTOR_USER,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.export_request']);
    expect(context.alerts.warn).toHaveBeenCalledWith(
      {
        alert: 'bulk_export',
        event: 'organisation.export_request',
        sensitive: false,
        orgId: ORG,
        userId: ACTOR_USER,
        organisationDataRequestId: RECORD,
      },
      'bulk export',
    );
  });

  it('refuses a second export while one is being prepared, without alerting', async () => {
    const fake = fakeForExport();
    fake.tenant.organisationDataRequest?.findFirst?.mockResolvedValue({ id: RECORD });
    const { context, response } = post(fake);
    expect((await response).json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.organisationDataRequest?.create).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
    expect(context.alerts.warn).not.toHaveBeenCalled();
  });

  it('runs while the organisation is suspended', async () => {
    const { response } = post(fakeForExport(), suspendedOwner());
    expect((await response).statusCode).toBe(200);
  });

  it('refuses Admissions OS support', async () => {
    const fake = fakeForExport();
    const { response } = post(fake, supportInOrg());
    expect((await response).json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(fake.tenant.organisationDataRequest?.create).not.toHaveBeenCalled();
  });
});

describe('POST /organisation-data-requests/:requestId/download', () => {
  const download = (fake: Fake, actor: Parameters<typeof call>[2] = actorAs('owner')) => {
    const context = setUp();
    return {
      context,
      response: call(context.routes, fake, actor, {
        method: 'POST',
        url: `/organisation-data-requests/${RECORD}/download`,
      }),
    };
  };

  it('gives a link for at most 300 seconds, audits it and alerts', async () => {
    const fake = withExport(fakeWithMember());
    const { context, response } = download(fake);
    expect((await response).json()).toEqual({
      requestId: RECORD,
      url: 'https://storage.synthetic.invalid/export?expires_in=300',
      expiresInSeconds: 300,
    });
    expect(context.storage.exportLinks).toEqual([{ storageKey: EXPORT_KEY, ttlSeconds: 300 }]);
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.export_download']);
    expect(context.alerts.warn).toHaveBeenCalledWith(
      expect.objectContaining({ alert: 'bulk_export', event: 'organisation.export_download' }),
      'bulk export',
    );
  });

  it('gives a link as long as the shared lifetime the staff app states, within storage’s cap', async () => {
    const fake = withExport(fakeWithMember());
    const { response } = download(fake);
    expect((await response).json()).toMatchObject({
      expiresInSeconds: ORGANISATION_EXPORT_LINK_SECONDS,
    });
    expect(ORGANISATION_EXPORT_LINK_SECONDS).toBeLessThanOrEqual(MAX_DOWNLOAD_LINK_SECONDS);
  });

  it.each([
    ['still being prepared', { status: 'in_progress', exportStorageKey: null }],
    ['past its 7 days', { exportExpiresAt: NOW }],
    ['deleted', { status: 'completed' }],
    ['failed', { status: 'failed', exportStorageKey: null }],
  ])('refuses an export %s, with no link and no audit', async (_case, overrides) => {
    const fake = withExport(fakeWithMember(), overrides);
    const { context, response } = download(fake);
    expect((await response).json()).toMatchObject({ error: { code: 'conflict' } });
    expect(context.storage.exportLinks).toEqual([]);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('answers not_found for a deletion request', async () => {
    const fake = withExport(fakeWithMember(), { kind: 'deletion', status: 'requested' });
    const { response } = download(fake);
    expect((await response).json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('runs while the organisation is suspended', async () => {
    const { response } = download(withExport(fakeWithMember()), suspendedOwner());
    expect((await response).statusCode).toBe(200);
  });

  it('refuses Admissions OS support, with no link', async () => {
    const fake = withExport(fakeWithMember());
    const { context, response } = download(fake, supportInOrg());
    expect((await response).json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(context.storage.exportLinks).toEqual([]);
  });
});

describe('POST /organisation-data-requests/deletion', () => {
  const ask = (fake: Fake, name: string, actor: Parameters<typeof call>[2] = actorAs('owner')) =>
    call(routes, fake, actor, {
      method: 'POST',
      url: '/organisation-data-requests/deletion',
      body: { confirmOrganisationName: name },
    });

  it('records the request due in 30 days, deletes nothing, and audits it', async () => {
    const fake = withOrganisationName(fakeWithMember());
    fake.tenant.organisationDataRequest?.create?.mockResolvedValue({ id: RECORD });
    const response = await ask(fake, ` ${ORGANISATION_NAME} `);
    expect(response.json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.organisationDataRequest?.create).toHaveBeenCalledWith({
      data: {
        orgId: ORG,
        kind: 'deletion',
        status: 'requested',
        requestedByMemberId: ME,
        requestedAt: NOW,
        dueAt: DUE,
      },
      select: { id: true },
    });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.deletion_request']);
  });

  it.each(['Synthetic Consultancy', 'synthetic consultancy pvt ltd', 'SYNTH-WRONG-NAME'])(
    'refuses the typed name "%s" without echoing it',
    async (typed) => {
      const fake = withOrganisationName(fakeWithMember());
      const response = await ask(fake, typed);
      expect(response.json()).toMatchObject({
        error: { code: 'invalid_input', issues: [{ path: 'body.confirmOrganisationName' }] },
      });
      expect(response.body).not.toContain(typed);
      expect(fake.tenant.organisationDataRequest?.create).not.toHaveBeenCalled();
      expect(auditActionsOf(fake.tenant)).toEqual([]);
    },
  );

  it('refuses a second open deletion request', async () => {
    const fake = withOrganisationName(fakeWithMember());
    fake.tenant.organisationDataRequest?.findFirst?.mockResolvedValue({ id: RECORD });
    const response = await ask(fake, ORGANISATION_NAME);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('runs while the organisation is suspended', async () => {
    const fake = withOrganisationName(fakeWithMember());
    fake.tenant.organisationDataRequest?.create?.mockResolvedValue({ id: RECORD });
    expect((await ask(fake, ORGANISATION_NAME, suspendedOwner())).statusCode).toBe(200);
  });

  it('refuses Admissions OS support', async () => {
    const fake = withOrganisationName(fakeWithMember());
    const response = await ask(fake, ORGANISATION_NAME, supportInOrg());
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
  });
});

describe('POST /organisation-data-requests/:requestId/withdraw', () => {
  const withdraw = (fake: Fake, actor: Parameters<typeof call>[2] = actorAs('owner')) =>
    call(routes, fake, actor, {
      method: 'POST',
      url: `/organisation-data-requests/${RECORD}/withdraw`,
    });

  it('withdraws an open deletion request, only while it is still open, and audits it', async () => {
    const fake = withExport(fakeWithMember(), { kind: 'deletion', status: 'requested' });
    const response = await withdraw(fake);
    expect(response.json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.organisationDataRequest?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, kind: 'deletion', status: 'requested' },
      data: { status: 'withdrawn', withdrawnByMemberId: ME, withdrawnAt: NOW },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.deletion_withdraw']);
  });

  it.each([
    ['an export', { kind: 'export', status: 'requested' }],
    ['already withdrawn', { kind: 'deletion', status: 'withdrawn' }],
    ['completed', { kind: 'deletion', status: 'completed' }],
  ])('refuses %s', async (_case, overrides) => {
    const fake = withExport(fakeWithMember(), overrides);
    const response = await withdraw(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.organisationDataRequest?.updateMany).not.toHaveBeenCalled();
  });

  it('refuses when it was completed a moment earlier', async () => {
    const fake = withExport(fakeWithMember(), { kind: 'deletion', status: 'requested' });
    fake.tenant.organisationDataRequest?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await withdraw(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('runs while the organisation is suspended', async () => {
    const fake = withExport(fakeWithMember(), { kind: 'deletion', status: 'requested' });
    expect((await withdraw(fake, suspendedOwner())).statusCode).toBe(200);
  });

  it('refuses Admissions OS support', async () => {
    const fake = withExport(fakeWithMember(), { kind: 'deletion', status: 'requested' });
    expect((await withdraw(fake, supportInOrg())).json()).toMatchObject({
      error: { code: 'support_read_only' },
    });
  });
});

describe('POST /organisation-data-requests/export with sealed values', () => {
  function ask(body: Record<string, unknown>, fake: Fake = withOrganisationName(fakeWithMember())) {
    fake.tenant.organisationDataRequest?.create?.mockResolvedValue({ id: RECORD });
    fake.tenant.job?.create?.mockResolvedValue({ id: 'cccccccccccccccccccccccd' });
    const context = setUp();
    return {
      fake,
      context,
      response: call(context.routes, fake, actorAs('owner'), {
        method: 'POST',
        url: '/organisation-data-requests/export',
        body,
      }),
    };
  }

  it('records the choice, writes the sealed values event beside the request, and alerts as sensitive', async () => {
    const { fake, context, response } = ask({
      includeSealedValues: true,
      confirmOrganisationName: ORGANISATION_NAME,
    });
    expect((await response).json()).toEqual({ requestId: RECORD });
    expect(fake.tenant.organisationDataRequest?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ includeSealedValues: true }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual([
      'organisation.export_sealed_values',
      'organisation.export_request',
    ]);
    expect(context.alerts.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'organisation.export_request', sensitive: true }),
      'bulk export',
    );
  });

  it.each([
    ['a wrong name', { includeSealedValues: true, confirmOrganisationName: 'Synthetic Other Ltd' }],
    ['no name', { includeSealedValues: true }],
  ])('refuses %s without echoing it, writing or alerting', async (_label, body) => {
    const { fake, context, response } = ask(body);
    const answer = await response;
    expect(answer.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.confirmOrganisationName' }] },
    });
    expect(answer.body).not.toContain('Synthetic Other Ltd');
    expect(fake.tenant.organisationDataRequest?.create).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
    expect(context.alerts.warn).not.toHaveBeenCalled();
  });

  it('leaves sealed values out by default, even when a name is typed', async () => {
    const { fake, response } = ask({ confirmOrganisationName: ORGANISATION_NAME });
    expect((await response).statusCode).toBe(200);
    expect(fake.tenant.organisationDataRequest?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ includeSealedValues: false }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.export_request']);
  });

  it('refuses a support session', async () => {
    const fake = withOrganisationName(fakeWithMember());
    const response = await call(setUp().routes, fake, supportInOrg(), {
      method: 'POST',
      url: '/organisation-data-requests/export',
      body: { includeSealedValues: true, confirmOrganisationName: ORGANISATION_NAME },
    });
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
  });

  it('alerts a download of an export with sealed values as sensitive', async () => {
    const fake = withExport(fakeWithMember(), { includeSealedValues: true });
    const context = setUp();
    const response = await call(context.routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/organisation-data-requests/${RECORD}/download`,
    });
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json<Record<string, unknown>>())).not.toContain('sensitive');
    expect(context.alerts.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'organisation.export_download', sensitive: true }),
      'bulk export',
    );
  });
});
