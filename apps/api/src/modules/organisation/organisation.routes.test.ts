import { describe, expect, it } from 'vitest';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ORG,
  type Fake,
} from '../../test/route-contract';
import { organisationRoutes } from './organisation.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const routes = organisationRoutes({ clock: () => NOW });
const settings = { legalName: 'Synthetic Consultancy Pvt Ltd', licenceNumber: 'SYNTHETIC-LIC-000' };

describeRouteContracts(routes, [
  { name: 'GET /organisation', method: 'GET', url: '/organisation', action: 'organisation.read' },
  {
    name: 'PUT /organisation',
    method: 'PUT',
    url: '/organisation',
    action: 'organisation.update',
    body: settings,
    invalid: { body: { ...settings, orgId: 'SYNTHETIC-ORG' }, echo: 'SYNTHETIC-ORG' },
  },
  {
    name: 'GET /branches',
    method: 'GET',
    url: '/branches',
    action: 'branch.read',
    invalid: { url: '/branches?cursor=SYNTHETIC-C', echo: 'SYNTHETIC-C' },
  },
  {
    name: 'POST /branches',
    method: 'POST',
    url: '/branches',
    action: 'branch.manage',
    body: { name: 'Synthetic branch' },
    invalid: { body: { name: '' }, echo: 'nothing-to-echo' },
  },
  {
    name: 'PATCH /branches/:branchId',
    method: 'PATCH',
    url: `/branches/${BRANCH}`,
    action: 'branch.manage',
    body: { address: null },
    readsRecord: true,
  },
  {
    name: 'POST /branches/:branchId/close',
    method: 'POST',
    url: `/branches/${BRANCH}/close`,
    action: 'branch.manage',
    readsRecord: true,
  },
]);

function withBranch(fake: Fake, closedAt: Date | null = null) {
  fake.tenant.branch?.findUnique?.mockResolvedValue({
    id: BRANCH,
    name: 'Synthetic branch',
    address: null,
    closedAt,
  });
  return fake;
}

describe('GET /organisation', () => {
  it('returns the name with the legal details, null until set', async () => {
    const fake = fakeWithMember();
    fake.directory.organisation.findUnique?.mockResolvedValue({ id: ORG, name: 'Synthetic' });
    const response = await call(routes, fake, actorAs('finance'), {
      method: 'GET',
      url: '/organisation',
    });
    expect(response.json()).toEqual({
      id: ORG,
      name: 'Synthetic',
      legalName: null,
      licenceNumber: null,
      vatNumber: null,
      paymentInstructions: null,
    });
  });
});

describe('PUT /organisation', () => {
  it('creates the profile on first save and audits', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: settings,
    });
    expect(response.json()).toEqual({ organisationId: ORG });
    expect(fake.tenant.organisationProfile?.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { ...settings, orgId: ORG } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.update']);
  });

  it('sets the VAT number when it is sent', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({ id: BRANCH });
    await call(routes, fake, actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: { ...settings, vatNumber: 'SYNTH-VAT-000' },
    });
    expect(fake.tenant.organisationProfile?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { ...settings, vatNumber: 'SYNTH-VAT-000' } }),
    );
  });

  it('leaves the VAT number alone when it is not sent', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({ id: BRANCH });
    await call(routes, fake, actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: settings,
    });
    expect(fake.tenant.organisationProfile?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: settings }),
    );
  });

  it('sets and clears the payment instructions the portal shows students', async () => {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({ id: BRANCH });
    const instructions = 'Pay into Synthetic Bank account 000 and quote your invoice number';
    await call(routes, fake, actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: { ...settings, paymentInstructions: instructions },
    });
    await call(routes, fake, actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: { ...settings, paymentInstructions: null },
    });
    const updates = fake.tenant.organisationProfile?.update?.mock.calls.map(
      (args: unknown[]) => (args[0] as { data: unknown }).data,
    );
    expect(updates).toEqual([
      { ...settings, paymentInstructions: instructions },
      { ...settings, paymentInstructions: null },
    ]);
  });

  it('refuses payment instructions longer than 2000 characters', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: { ...settings, paymentInstructions: 'x'.repeat(2001) },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });

  it('refuses payment instructions that promise an outcome, without echoing them', async () => {
    const fake = fakeWithMember();
    const instructions = 'Pay Synthetic Bank and your visa is guaranteed';
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: { ...settings, paymentInstructions: instructions },
    });
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.paymentInstructions' }] },
    });
    expect(response.body).not.toContain(instructions);
    expect(fake.tenant.organisationProfile?.update).not.toHaveBeenCalled();
    expect(fake.tenant.organisationProfile?.create).not.toHaveBeenCalled();
  });

  it('rejects a VAT number with other characters without echoing it', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('owner'), {
      method: 'PUT',
      url: '/organisation',
      body: { ...settings, vatNumber: 'SYNTH VAT/000' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTH VAT/000');
  });
});

describe('branches', () => {
  it('reports an open and a closed branch', async () => {
    const fake = fakeWithMember();
    fake.tenant.branch?.findMany?.mockResolvedValue([
      { id: BRANCH, name: 'A', address: null, closedAt: null },
      { id: ORG, name: 'B', address: 'Synthetic street', closedAt: NOW },
    ]);
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: '/branches',
    });
    expect(response.json()).toMatchObject({
      items: [{ status: 'open' }, { status: 'closed', address: 'Synthetic street' }],
    });
  });

  it('refuses a name another branch has', async () => {
    const fake = fakeWithMember();
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/branches',
      body: { name: 'Synthetic branch' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses to close a branch with active students', async () => {
    const fake = withBranch(fakeWithMember());
    fake.tenant.student?.count?.mockResolvedValue(1);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/branches/${BRANCH}/close`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.branch?.update).not.toHaveBeenCalled();
  });

  it('closes an empty branch and audits', async () => {
    const fake = withBranch(fakeWithMember());
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/branches/${BRANCH}/close`,
    });
    expect(response.json()).toEqual({ branchId: BRANCH });
    expect(fake.tenant.branch?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { closedAt: NOW } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['branch.close']);
  });

  it('refuses to close a branch twice', async () => {
    const fake = withBranch(fakeWithMember(), NOW);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/branches/${BRANCH}/close`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});
