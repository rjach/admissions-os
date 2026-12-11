import { describe, expect, it } from 'vitest';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  RECORD,
} from '../../test/route-contract';
import { providerRoutes } from './providers.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const routes = providerRoutes({ clock: () => NOW });
const SOURCE = 'https://register.synthetic.invalid/provider/1';
const createBody = { name: 'Synthetic Institute', destinationCountry: 'AU', channel: 'direct' };
const checkBody = {
  status: 'registered',
  registrationCode: 'SYNTH01',
  sourceUrl: SOURCE,
  checkedOn: '2026-12-01',
};

describeRouteContracts(routes, [
  {
    name: 'GET /providers',
    method: 'GET',
    url: '/providers',
    action: 'provider.read',
    invalid: { url: '/providers?status=SYNTHETIC-STATUS', echo: 'SYNTHETIC-STATUS' },
  },
  {
    name: 'GET /providers/:providerId',
    method: 'GET',
    url: `/providers/${RECORD}`,
    action: 'provider.read',
    invalid: { url: '/providers/SYNTHETIC-P', echo: 'SYNTHETIC-P' },
    readsRecord: true,
  },
  {
    name: 'GET /providers/:providerId/registration-checks',
    method: 'GET',
    url: `/providers/${RECORD}/registration-checks`,
    action: 'provider.read',
    invalid: { url: `/providers/${RECORD}/registration-checks?limit=SYNTH-L`, echo: 'SYNTH-L' },
    readsRecord: true,
  },
  {
    name: 'POST /providers',
    method: 'POST',
    url: '/providers',
    action: 'provider.manage',
    body: createBody,
    invalid: { body: { ...createBody, orgId: ORG }, echo: ORG },
  },
  {
    name: 'PATCH /providers/:providerId',
    method: 'PATCH',
    url: `/providers/${RECORD}`,
    action: 'provider.manage',
    body: { name: 'Renamed Synthetic Institute' },
    invalid: { body: { portalUrl: 'http://SYNTHETIC-HOST.invalid' }, echo: 'SYNTHETIC-HOST' },
    readsRecord: true,
  },
  {
    name: 'POST /providers/:providerId/registration-checks',
    method: 'POST',
    url: `/providers/${RECORD}/registration-checks`,
    action: 'provider.manage',
    body: checkBody,
    invalid: { body: { ...checkBody, registrationCode: 'SYNTH<01>' }, echo: 'SYNTH<01>' },
    readsRecord: true,
  },
]);

const providerRow = {
  id: RECORD,
  name: 'Synthetic Institute',
  destinationCountry: 'AU',
  channel: 'direct',
  aggregatorName: null,
  archivedAt: null,
  registrationCheckId: 'abababababababababababab',
  registrationStatus: 'registered',
  registrationCode: 'SYNTH01',
  registrationCheckedOn: '2026-12-01',
  agreementStartsOn: '2026-01-01',
  agreementEndsOn: null,
  portalUrl: null,
  allocationNote: null,
  englishMinimum: null,
  englishMinimumSourceUrl: null,
  englishMinimumCheckedOn: null,
  createdByMemberId: ME,
  createdAt: NOW,
  updatedAt: NOW,
};

describe('POST /providers', () => {
  it('creates the provider and audits it', async () => {
    const fake = fakeWithMember();
    fake.tenant.provider?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/providers',
      body: { ...createBody, portalUrl: 'https://portal.synthetic.invalid' },
    });
    expect(response.json()).toEqual({ providerId: RECORD });
    expect(fake.tenant.provider?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          channel: 'direct',
          createdByMemberId: ME,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['provider.create']);
  });

  it('refuses an aggregator channel with no aggregator name', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/providers',
      body: { ...createBody, channel: 'aggregator' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(fake.tenant.provider?.create).not.toHaveBeenCalled();
  });

  it('requires a source and checked date for a provider English minimum', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/providers',
      body: { ...createBody, englishMinimum: 'IELTS 6.5' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(fake.tenant.provider?.create).not.toHaveBeenCalled();
  });
});

describe('PATCH /providers/:providerId', () => {
  const patch = (body: Record<string, unknown>, fake = fakeWithMember()) => {
    fake.tenant.provider?.findUnique?.mockResolvedValue(providerRow);
    return {
      fake,
      response: call(routes, fake, actorAs('branch_manager'), {
        method: 'PATCH',
        url: `/providers/${RECORD}`,
        body,
      }),
    };
  };

  it('archives the provider and audits it', async () => {
    const { fake, response } = patch({ archived: true });
    expect((await response).json()).toEqual({ providerId: RECORD });
    expect(fake.tenant.provider?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ archivedAt: NOW }) as unknown }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['provider.update']);
  });

  it('stores a sourced provider English minimum through the tenant route', async () => {
    const body = {
      englishMinimum: 'IELTS 6.5',
      englishMinimumSourceUrl: SOURCE,
      englishMinimumCheckedOn: '2026-12-01',
    };
    const { fake, response } = patch(body);
    expect((await response).json()).toEqual({ providerId: RECORD });
    expect(fake.tenant.provider?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining(body) as unknown }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['provider.update']);
  });

  it('refuses an agreement end before the stored start', async () => {
    const { fake, response } = patch({ agreementEndsOn: '2025-12-31' });
    expect((await response).json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.agreementEndsOn' }] },
    });
    expect(fake.tenant.provider?.update).not.toHaveBeenCalled();
  });

  it('refuses a switch to an aggregator without naming it', async () => {
    const { response } = patch({ channel: 'aggregator' });
    expect((await response).json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.aggregatorName' }] },
    });
  });
});

describe('POST /providers/:providerId/registration-checks', () => {
  const record = (body: Record<string, unknown>, fake = fakeWithMember()) => {
    fake.tenant.provider?.findUnique?.mockResolvedValue({ id: RECORD });
    fake.tenant.providerRegistrationCheck?.create?.mockResolvedValue({
      id: 'cdcdcdcdcdcdcdcdcdcdcdcd',
    });
    return call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/providers/${RECORD}/registration-checks`,
      body,
    });
  };

  it('records the check, makes it current and audits it', async () => {
    const fake = fakeWithMember();
    const response = await record(checkBody, fake);
    expect(response.json()).toEqual({
      providerId: RECORD,
      checkId: 'cdcdcdcdcdcdcdcdcdcdcdcd',
      isCurrent: true,
    });
    expect(fake.tenant.provider?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          registrationCheckId: 'cdcdcdcdcdcdcdcdcdcdcdcd',
          registrationStatus: 'registered',
          registrationCode: 'SYNTH01',
          registrationCheckedOn: '2026-12-01',
        },
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['provider.registration_check']);
  });

  it('keeps an older check as history when a later one is current', async () => {
    const fake = fakeWithMember();
    fake.tenant.provider?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await record(checkBody, fake);
    expect(response.json()).toMatchObject({ isCurrent: false });
  });

  it('refuses a check dated in the future', async () => {
    const fake = fakeWithMember();
    const response = await record({ ...checkBody, checkedOn: '2026-12-07' }, fake);
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.checkedOn' }] },
    });
    expect(fake.tenant.providerRegistrationCheck?.create).not.toHaveBeenCalled();
  });
});

describe('GET /providers/:providerId', () => {
  it('shows the current check and no gates for a registered provider in agreement', async () => {
    const fake = fakeWithMember();
    fake.tenant.provider?.findUnique?.mockResolvedValue(providerRow);
    fake.tenant.providerRegistrationCheck?.findFirst?.mockResolvedValue({
      id: 'abababababababababababab',
      status: 'registered',
      registrationCode: 'SYNTH01',
      sourceUrl: SOURCE,
      checkedOn: '2026-12-01',
      note: null,
      recordedByMemberId: ME,
      createdAt: NOW,
    });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: `/providers/${RECORD}`,
    });
    const body = response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      gates: [],
      registration: { status: 'registered', checkedOn: '2026-12-01' },
      currentCheck: { sourceUrl: SOURCE },
    });
    expect(body).not.toHaveProperty('createdByMemberId');
  });

  it('closes the gate on a check more than 30 days old', async () => {
    const fake = fakeWithMember();
    fake.tenant.provider?.findUnique?.mockResolvedValue({
      ...providerRow,
      registrationCheckedOn: '2026-11-05',
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/providers/${RECORD}`,
    });
    expect(response.json()).toMatchObject({ gates: ['registration_out_of_date'] });
  });
});
