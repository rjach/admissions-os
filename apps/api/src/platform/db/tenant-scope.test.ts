import { describe, expect, it } from 'vitest';
import {
  assertGlobalModel,
  assertResultInTenant,
  scopeToTenant,
  TenantScopeError,
} from './tenant-scope';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

describe('scopeToTenant: reads', () => {
  it('adds the organisation to a list query with no filter', () => {
    expect(scopeToTenant('Branch', 'findMany', undefined, ORG_A)).toEqual({
      where: { AND: [{}, { orgId: ORG_A }] },
    });
  });

  it('keeps the caller filter and adds the organisation', () => {
    const scoped = scopeToTenant('Branch', 'findMany', { where: { name: 'Main' }, take: 5 }, ORG_A);
    expect(scoped).toEqual({ where: { AND: [{ name: 'Main' }, { orgId: ORG_A }] }, take: 5 });
  });

  it('cannot be widened with OR', () => {
    const where = { OR: [{ name: 'Main' }, { name: 'Other' }] };
    const scoped = scopeToTenant('Branch', 'findMany', { where }, ORG_A);
    expect(scoped.where).toEqual({ AND: [where, { orgId: ORG_A }] });
  });

  it('adds the organisation beside the unique field on a lookup by id', () => {
    const scoped = scopeToTenant('Branch', 'findUnique', { where: { id: 'x' } }, ORG_A);
    expect(scoped.where).toEqual({ id: 'x', orgId: ORG_A });
  });

  it.each(['count', 'aggregate', 'groupBy', 'findFirst', 'findFirstOrThrow'])(
    'scopes %s',
    (operation) => {
      const scoped = scopeToTenant('Branch', operation, {}, ORG_A);
      expect(scoped.where).toEqual({ AND: [{}, { orgId: ORG_A }] });
    },
  );
});

describe('scopeToTenant: writes', () => {
  it('stamps the organisation on create', () => {
    const scoped = scopeToTenant('Branch', 'create', { data: { name: 'Main' } }, ORG_A);
    expect(scoped.data).toEqual({ name: 'Main', orgId: ORG_A });
  });

  it('stamps the organisation on every row of createMany', () => {
    const data = [{ name: 'One' }, { name: 'Two' }];
    const scoped = scopeToTenant('Branch', 'createMany', { data }, ORG_A);
    expect(scoped.data).toEqual([
      { name: 'One', orgId: ORG_A },
      { name: 'Two', orgId: ORG_A },
    ]);
  });

  it('scopes update and delete by id', () => {
    for (const operation of ['update', 'delete']) {
      const scoped = scopeToTenant('Branch', operation, { where: { id: 'x' }, data: {} }, ORG_A);
      expect(scoped.where).toEqual({ id: 'x', orgId: ORG_A });
    }
  });

  it('scopes updateMany and deleteMany', () => {
    for (const operation of ['updateMany', 'deleteMany']) {
      const scoped = scopeToTenant('Branch', operation, { where: { name: 'x' } }, ORG_A);
      expect(scoped.where).toEqual({ AND: [{ name: 'x' }, { orgId: ORG_A }] });
    }
  });

  it('scopes both halves of an upsert', () => {
    const scoped = scopeToTenant(
      'Branch',
      'upsert',
      { where: { id: 'x' }, create: { name: 'Main' }, update: { name: 'Main' } },
      ORG_A,
    );
    expect(scoped.where).toEqual({ id: 'x', orgId: ORG_A });
    expect(scoped.create).toEqual({ name: 'Main', orgId: ORG_A });
  });
});

describe('scopeToTenant: refusals', () => {
  it('refuses a filter that names another organisation', () => {
    expect(() => scopeToTenant('Branch', 'findMany', { where: { orgId: ORG_B } }, ORG_A)).toThrow(
      TenantScopeError,
    );
  });

  it('refuses a create that names another organisation', () => {
    expect(() =>
      scopeToTenant('Branch', 'create', { data: { name: 'x', orgId: ORG_B } }, ORG_A),
    ).toThrow(TenantScopeError);
  });

  it('refuses another organisation hidden in a nested write', () => {
    const data = { name: 'x', memberships: { create: [{ role: 'owner', orgId: ORG_B }] } };
    expect(() => scopeToTenant('Branch', 'create', { data }, ORG_A)).toThrow(TenantScopeError);
  });

  it('refuses another organisation hidden inside OR', () => {
    const where = { OR: [{ name: 'x' }, { orgId: ORG_B }] };
    expect(() => scopeToTenant('Branch', 'findMany', { where }, ORG_A)).toThrow(TenantScopeError);
  });

  it('refuses to move a row to another organisation, even the same one', () => {
    const args = { where: { id: 'x' }, data: { orgId: ORG_A } };
    expect(() => scopeToTenant('Branch', 'update', args, ORG_A)).toThrow(TenantScopeError);
    expect(() => scopeToTenant('Branch', 'updateMany', args, ORG_A)).toThrow(TenantScopeError);
  });

  it.each(['findRaw', 'aggregateRaw', '$runCommandRaw', 'someFutureOperation'])(
    'refuses %s',
    (operation) => {
      expect(() => scopeToTenant('Branch', operation, {}, ORG_A)).toThrow(TenantScopeError);
    },
  );

  it('refuses a global model', () => {
    expect(() => scopeToTenant('Organisation', 'findMany', {}, ORG_A)).toThrow(/globalDb/);
  });
});

describe('assertResultInTenant', () => {
  it('accepts rows of the current organisation', () => {
    const rows = [{ id: '1', orgId: ORG_A, createdAt: new Date() }];
    expect(() => assertResultInTenant(rows, ORG_A, 'Branch')).not.toThrow();
  });

  it('accepts null and counts', () => {
    expect(() => assertResultInTenant(null, ORG_A, 'Branch')).not.toThrow();
    expect(() => assertResultInTenant(3, ORG_A, 'Branch')).not.toThrow();
  });

  it('rejects a row of another organisation', () => {
    expect(() => assertResultInTenant([{ id: '1', orgId: ORG_B }], ORG_A, 'Branch')).toThrow(
      TenantScopeError,
    );
  });

  it('rejects a foreign row pulled in through an include', () => {
    const row = { id: '1', orgId: ORG_A, memberships: [{ id: '2', orgId: ORG_B }] };
    expect(() => assertResultInTenant(row, ORG_A, 'Branch')).toThrow(TenantScopeError);
  });
});

describe('assertGlobalModel', () => {
  it('allows global models and refuses tenant models', () => {
    expect(() => assertGlobalModel('Organisation')).not.toThrow();
    expect(() => assertGlobalModel('Membership')).toThrow(TenantScopeError);
  });

  // Admin credentials, sessions and the admin audit log belong to platform/admin-auth
  // and the admin client. Customer sign-in code holds the global client and must not reach them.
  it.each(['PlatformStaff', 'PlatformSession', 'PlatformAuditEvent'])(
    'refuses the admin portal model %s',
    (model) => {
      expect(() => assertGlobalModel(model)).toThrow(/only through the admin clients/);
    },
  );

  it('allows plans and feature flags, which the flag check and billing read', () => {
    expect(() => assertGlobalModel('Plan')).not.toThrow();
    expect(() => assertGlobalModel('FeatureFlag')).not.toThrow();
  });

  // Founder approval, 10 December 2026: our own invoice and credit note number series per
  // fiscal year. A kind, a label, a counter and a flag; no tenant data.
  it('allows our invoice number series, which holds no tenant data', () => {
    expect(() => assertGlobalModel('PlatformInvoiceSeries')).not.toThrow();
  });

  it('refuses our invoice number series on the tenant client', () => {
    expect(() => scopeToTenant('PlatformInvoiceSeries', 'findMany', {}, ORG_A)).toThrow(
      /globalDb/,
    );
  });
});
