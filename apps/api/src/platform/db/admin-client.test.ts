import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_AUTH_MODEL_OPERATIONS,
  ADMIN_MODEL_ACCESS,
  ADMIN_MODEL_OPERATIONS,
  assertAdminCall,
  assertAllowedOperation,
} from './admin-client';
import { TenantScopeError } from './tenant-scope';

const allModels = Prisma.dmmf.datamodel.models.map((model) => model.name);

describe('the admin client allow-list', () => {
  it.each([
    ['AuditEvent', 'findMany'],
    ['Session', 'findUnique'],
    ['PlatformSession', 'findUnique'],
    // A student model does not exist yet. When it does, it is refused until listed.
    ['Student', 'findMany'],
    ['Document', 'findMany'],
  ])('refuses %s.%s, a model the portal may not reach', (model, operation) => {
    expect(() => assertAdminCall(model, operation, { select: { id: true } })).toThrow(
      TenantScopeError,
    );
  });

  it.each([
    ['PlatformAuditEvent', 'update'],
    ['PlatformAuditEvent', 'updateMany'],
    ['PlatformAuditEvent', 'delete'],
    ['PlatformAuditEvent', 'deleteMany'],
    ['PlanChange', 'update'],
    ['PlanChange', 'delete'],
    ['Organisation', 'delete'],
    ['Branch', 'create'],
    ['Membership', 'update'],
    ['User', 'update'],
    ['User', 'findMany'],
    ['User', 'findFirst'],
    ['PlatformStaff', 'update'],
    ['PlatformStaff', 'updateMany'],
  ])('refuses %s.%s, an operation not listed for the model', (model, operation) => {
    expect(() => assertAdminCall(model, operation, { select: { id: true } })).toThrow(
      /not allowed on the admin client/,
    );
  });

  it('refuses a raw command', () => {
    expect(() => assertAdminCall(undefined, '$runCommandRaw', {})).toThrow(/Raw command/);
  });

  it('allows a listed operation on a listed model', () => {
    expect(() =>
      assertAdminCall('Organisation', 'findMany', { select: { id: true, name: true } }),
    ).not.toThrow();
  });

  it('lists only models that exist in the schema', () => {
    for (const model of Object.keys(ADMIN_MODEL_OPERATIONS)) expect(allModels).toContain(model);
    for (const model of Object.keys(ADMIN_AUTH_MODEL_OPERATIONS)) {
      expect(allModels).toContain(model);
    }
  });

  it('gives no admin client a way to change or remove an admin audit event', () => {
    for (const table of [ADMIN_MODEL_OPERATIONS, ADMIN_AUTH_MODEL_OPERATIONS]) {
      const operations = [...(table.PlatformAuditEvent ?? [])];
      expect(operations.filter((name) => /update|delete|upsert/i.test(name))).toEqual([]);
    }
  });
});

describe('credential fields on the handlers client', () => {
  it.each([
    ['select', { select: { id: true, passwordHash: true } }, 'the select names passwordHash'],
    [
      'where',
      { where: { inviteTokenHash: 'x' }, select: { id: true } },
      'the filter names inviteTokenHash',
    ],
    [
      'nested where',
      { where: { OR: [{ lockedUntil: null }] }, select: { id: true } },
      'the filter names lockedUntil',
    ],
    [
      'orderBy',
      { select: { id: true }, orderBy: { failedSignInCount: 'asc' } },
      'the order names failedSignInCount',
    ],
  ])('refuses a staff read that names a credential in %s', (_part, args, refusal) => {
    expect(() => assertAdminCall('PlatformStaff', 'findMany', args)).toThrow(refusal);
  });

  it('refuses finding a person by email, which would tell the portal who has an account', () => {
    expect(() =>
      assertAdminCall('User', 'findUnique', {
        where: { email: 'someone@synthetic.invalid' },
        select: { email: true },
      }),
    ).toThrow('the filter names email');
  });

  it('refuses a staff read without select, which would return every field', () => {
    expect(() => assertAdminCall('PlatformStaff', 'findMany', {})).toThrow(/must name its fields/);
  });

  it('refuses include on a model with credentials', () => {
    expect(() =>
      assertAdminCall('User', 'findUnique', {
        where: { id: 'a' },
        select: { email: true },
        include: { x: true },
      }),
    ).toThrow('the argument include is not allowed');
  });

  it('refuses reading a membership invite hash', () => {
    expect(() =>
      assertAdminCall('Membership', 'findFirst', { select: { inviteTokenHash: true } }),
    ).toThrow('the select names inviteTokenHash');
  });

  // User has no name column: the owner's name is read from the membership.
  it('allows the owner contact read', () => {
    expect(() =>
      assertAdminCall('User', 'findUnique', { where: { id: 'a' }, select: { email: true } }),
    ).not.toThrow();
  });

  it('lists only fields that exist in the schema', () => {
    const fieldsOf = (model: string) =>
      Prisma.dmmf.datamodel.models
        .find((entry) => entry.name === model)
        ?.fields.map((f) => f.name) ?? [];
    for (const [model, access] of Object.entries(ADMIN_MODEL_ACCESS)) {
      for (const field of [...access.readable, ...access.writable]) {
        expect(fieldsOf(model), `${model}.${field}`).toContain(field);
      }
    }
  });
});

describe('arguments and fields outside the allow-list', () => {
  // The review's probe calls (064e24f..adafa8d, finding 1): each read a credential before this guard.
  it.each([
    ['Membership', 'groupBy', { by: ['inviteTokenHash'], _count: { _all: true } }],
    ['Membership', 'groupBy', { by: ['orgId'], _max: { inviteTokenHash: true } }],
    ['User', 'findMany', { select: { id: true }, distinct: ['passwordHash'] }],
    ['Membership', 'groupBy', { by: ['orgId'], having: { inviteTokenHash: { not: null } } }],
  ])('refuses the probe %s.%s %j', (model, operation, args) => {
    expect(() => assertAdminCall(model, operation, args)).toThrow(TenantScopeError);
  });

  it.each(['_min', '_max', '_sum', '_avg', 'having', 'distinct', 'include', 'omit', 'skip'])(
    'refuses the argument %s, which is not on the list',
    (argument) => {
      expect(() =>
        assertAdminCall('Organisation', 'findMany', { select: { id: true }, [argument]: {} }),
      ).toThrow(`the argument ${argument} is not allowed`);
    },
  );

  it('refuses a grouping key the model does not list', () => {
    expect(() =>
      assertAdminCall('Branch', 'groupBy', { by: ['orgId', 'createdAt'], _count: { _all: true } }),
    ).toThrow('the grouping names createdAt');
  });

  it('refuses a count of a field the model does not list', () => {
    expect(() =>
      assertAdminCall('Membership', 'groupBy', {
        by: ['orgId'],
        _count: { inviteTokenHash: true },
      }),
    ).toThrow('the count names inviteTokenHash');
  });

  it('refuses a column nobody has listed, so a new column is unreadable until reviewed', () => {
    expect(() =>
      assertAdminCall('Organisation', 'findMany', { select: { id: true, newColumn: true } }),
    ).toThrow('the select names newColumn');
  });

  it('refuses a row read without select on a model with no credentials', () => {
    expect(() => assertAdminCall('Plan', 'findMany', {})).toThrow('must name its fields');
  });

  it('refuses a nested select, which would reach another model', () => {
    expect(() =>
      assertAdminCall('Organisation', 'findMany', { select: { id: true, name: { select: {} } } }),
    ).toThrow('the select names name');
  });

  it('refuses a filter on a field the model does not list', () => {
    expect(() =>
      assertAdminCall('Membership', 'count', { where: { OR: [{ inviteTokenHash: null }] } }),
    ).toThrow('the filter names inviteTokenHash');
  });

  it.each([
    ['createdAt', { createdAt: new Date(0) }],
    ['id', { id: 'b' }],
  ])('refuses an organisation update that writes %s', (field, data) => {
    expect(() =>
      assertAdminCall('Organisation', 'update', { where: { id: 'a' }, data, select: { id: true } }),
    ).toThrow(`the data names ${field}`);
  });

  it('refuses an organisation update filtered on a field the model does not list', () => {
    expect(() =>
      assertAdminCall('Organisation', 'update', {
        where: { slug: 'synthetic' },
        data: { status: 'suspended' },
        select: { id: true },
      }),
    ).toThrow('the filter names slug');
  });

  it('refuses writing a field the model does not list, such as back-dating an audit event', () => {
    expect(() =>
      assertAdminCall('PlatformAuditEvent', 'create', {
        data: {
          staffId: 'a',
          action: 'tenant.create',
          targetType: 'organisation',
          targetId: 'b',
          reason: 'synthetic',
          requestId: 'r',
          occurredAt: new Date(0),
        },
        select: { id: true },
      }),
    ).toThrow('the data names occurredAt');
  });

  it.each([
    [
      'Branch',
      'groupBy',
      { by: ['orgId'], where: { orgId: { in: ['a'] } }, _count: { _all: true } },
    ],
    ['Membership', 'count', { where: { orgId: 'a', status: 'active' } }],
    [
      'FeatureFlag',
      'upsert',
      {
        where: { key_targetOrganisationId: { key: 'k', targetOrganisationId: '' } },
        create: {
          key: 'k',
          scope: 'global',
          targetOrganisationId: '',
          enabled: true,
          changedByStaffId: 's',
        },
        update: { enabled: true, changedByStaffId: 's' },
        select: { id: true },
      },
    ],
    [
      'PlatformAuditEvent',
      'findMany',
      {
        where: { action: 'plan.change', id: { lt: 'a' } },
        orderBy: { id: 'desc' },
        take: 51,
        select: { id: true, staffId: true, action: true, reason: true, occurredAt: true },
      },
    ],
    [
      'Organisation',
      'update',
      { where: { id: 'a' }, data: { status: 'suspended' }, select: { id: true } },
    ],
  ])('allows %s.%s as the handlers call it', (model, operation, args) => {
    expect(() => assertAdminCall(model, operation, args)).not.toThrow();
  });
});

describe('support access requests on the admin client', () => {
  const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const now = new Date('2026-12-09T10:00:00Z');

  it.each([
    [
      'create',
      {
        data: {
          orgId: ORG,
          reason: 'Synthetic reason for access',
          durationMinutes: 60,
          requestedByStaffId: 'b',
          status: 'requested',
        },
        select: { id: true, requestedAt: true },
      },
    ],
    [
      'findMany',
      {
        where: { orgId: ORG },
        orderBy: { id: 'desc' },
        take: 21,
        select: {
          id: true,
          orgId: true,
          reason: true,
          durationMinutes: true,
          requestedByStaffId: true,
          requestedAt: true,
          status: true,
          decidedAt: true,
          accessEndsAt: true,
          endedAt: true,
          endedBy: true,
        },
      },
    ],
    [
      'findFirst',
      {
        where: {
          orgId: ORG,
          OR: [{ status: 'requested' }, { status: 'approved', accessEndsAt: { gt: now } }],
        },
        select: { id: true },
      },
    ],
    [
      'updateMany',
      {
        where: { id: 'c', orgId: ORG, status: 'approved', accessEndsAt: { gt: now } },
        data: { status: 'ended', endedAt: now, endedBy: 'support' },
      },
    ],
  ])('allows %s as the admin support service calls it', (operation, args) => {
    expect(() => assertAdminCall('SupportAccessRequest', operation, args)).not.toThrow();
  });

  it.each(['update', 'upsert', 'delete', 'deleteMany', 'aggregate'])(
    'refuses SupportAccessRequest.%s',
    (operation) => {
      expect(() =>
        assertAdminCall('SupportAccessRequest', operation, { select: { id: true } }),
      ).toThrow(/not allowed on the admin client/);
    },
  );

  it.each([
    ['approve it, which is the owner’s alone', { status: 'approved', accessEndsAt: now }],
    ['name the deciding member', { decidedByMemberId: 'd' }],
    ['set the decision time', { decidedAt: now }],
    ['back-date it', { requestedAt: new Date(0) }],
  ])('refuses a write that would %s', (_case, data) => {
    expect(() =>
      assertAdminCall('SupportAccessRequest', 'updateMany', { where: { id: 'c' }, data }),
    ).toThrow(/the data names/);
  });

  it('refuses reading which member decided', () => {
    expect(() =>
      assertAdminCall('SupportAccessRequest', 'findMany', {
        where: { orgId: ORG },
        select: { id: true, decidedByMemberId: true },
      }),
    ).toThrow('the select names decidedByMemberId');
  });

  it('refuses filtering on the reason text', () => {
    expect(() =>
      assertAdminCall('SupportAccessRequest', 'findMany', {
        where: { reason: { contains: 'synthetic' } },
        select: { id: true },
      }),
    ).toThrow('the filter names reason');
  });
});

describe('organisation data requests on the admin client', () => {
  const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const listCall = {
    where: { orgId: ORG, kind: 'deletion', status: 'requested', id: { lt: 'c' } },
    orderBy: { id: 'desc' },
    take: 26,
    select: { id: true, orgId: true, kind: true, status: true, requestedAt: true, dueAt: true },
  };

  it('allows the list as the admin data requests service calls it', () => {
    expect(() => assertAdminCall('OrganisationDataRequest', 'findMany', listCall)).not.toThrow();
  });

  it.each(['findUnique', 'findFirst', 'create', 'update', 'updateMany', 'delete', 'deleteMany'])(
    'refuses OrganisationDataRequest.%s: the admin portal only reads the list',
    (operation) => {
      expect(() =>
        assertAdminCall('OrganisationDataRequest', operation, { select: { id: true } }),
      ).toThrow(/not allowed on the admin client/);
    },
  );

  it.each([
    'exportStorageKey',
    'exportBytes',
    'exportExpiresAt',
    'requestedByMemberId',
    'withdrawnByMemberId',
    'failureCode',
  ])('refuses reading %s', (field) => {
    expect(() =>
      assertAdminCall('OrganisationDataRequest', 'findMany', {
        where: { orgId: ORG },
        select: { id: true, [field]: true },
      }),
    ).toThrow(`the select names ${field}`);
  });

  it('refuses filtering on the export file', () => {
    expect(() =>
      assertAdminCall('OrganisationDataRequest', 'findMany', {
        where: { exportStorageKey: { startsWith: 'org/' } },
        select: { id: true },
      }),
    ).toThrow('the filter names exportStorageKey');
  });

  it('refuses a student’s data request, which is student data', () => {
    expect(() =>
      assertAdminCall('DataRequest', 'findMany', { select: { id: true, status: true } }),
    ).toThrow(/not reachable from the admin portal/);
  });
});

describe('our billing on the admin client', () => {
  const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';

  it.each([
    [
      'PlatformInvoiceSeries',
      'update',
      { where: { id: 's' }, data: { nextNumber: { increment: 1 } }, select: { nextNumber: true } },
    ],
    [
      'PlatformInvoiceSeries',
      'updateMany',
      { where: { kind: 'invoice', current: true }, data: { current: false } },
    ],
    [
      'PlatformInvoice',
      'findMany',
      {
        where: { status: 'issued', id: { lt: 'c' } },
        orderBy: { id: 'desc' },
        take: 26,
        select: { id: true, orgId: true, number: true, totalMinor: true, paymentStatus: true },
      },
    ],
    [
      'PlatformInvoice',
      'findMany',
      {
        // The admin invoice list filtered by payment state: issued invoices only.
        where: { orgId: ORG, status: 'issued', paymentStatus: 'unpaid', id: { lt: 'c' } },
        orderBy: { id: 'desc' },
        take: 26,
        select: { id: true, orgId: true, paymentStatus: true },
      },
    ],
    [
      'PlatformInvoice',
      'update',
      {
        where: { id: 'i' },
        data: { receivedMinor: 100, paymentStatus: 'part_paid' },
        select: { id: true },
      },
    ],
    [
      // Issuing copies our bank details and the due date (10 December 2026).
      'PlatformInvoice',
      'update',
      {
        where: { id: 'i' },
        data: {
          status: 'issued',
          sellerBank: {
            bankName: 'Synthetic Bank',
            accountName: 'Synthetic Seller',
            accountNumber: 'SYNTH-ACCOUNT-000',
            branch: 'Synthetic branch',
          },
          dueOn: new Date(0),
        },
        select: { id: true },
      },
    ],
    [
      'PlatformInvoice',
      'findUnique',
      { where: { id: 'i' }, select: { id: true, sellerBank: true, dueOn: true } },
    ],
    [
      'PlatformPayment',
      'create',
      {
        data: {
          orgId: ORG,
          invoiceId: 'i',
          amountMinor: 100,
          currency: 'NPR',
          receivedOn: new Date(0),
          bankReference: 'SYNTHETIC-REF-0',
          bankName: 'Synthetic Bank',
          recordedByStaffId: 's',
        },
        select: { id: true },
      },
    ],
    [
      'OrganisationProfile',
      'findFirst',
      { where: { orgId: ORG }, select: { legalName: true, vatNumber: true } },
    ],
    [
      'Branch',
      'count',
      { where: { orgId: ORG, OR: [{ closedAt: { isSet: false } }, { closedAt: null }] } },
    ],
  ])('allows %s.%s as the billing services call it', (model, operation, args) => {
    expect(() => assertAdminCall(model, operation, args)).not.toThrow();
  });

  it.each([
    ['PlatformInvoice', 'delete'],
    ['PlatformInvoice', 'deleteMany'],
    ['PlatformInvoice', 'updateMany'],
    ['PlatformPayment', 'update'],
    ['PlatformPayment', 'delete'],
    ['PlatformCreditNote', 'update'],
    ['PlatformCreditNote', 'delete'],
    ['PlatformInvoiceSeries', 'delete'],
    ['OrganisationProfile', 'update'],
    ['BillingEvent', 'findMany'],
  ])('refuses %s.%s', (model, operation) => {
    expect(() => assertAdminCall(model, operation, { select: { id: true } })).toThrow(
      TenantScopeError,
    );
  });

  it('refuses back-dating an invoice draft', () => {
    expect(() =>
      assertAdminCall('PlatformInvoice', 'update', {
        where: { id: 'i' },
        data: { draftedAt: new Date(0) },
        select: { id: true },
      }),
    ).toThrow('the data names draftedAt');
  });

  it('refuses reading the organisation profile beyond the buyer details', () => {
    expect(() =>
      assertAdminCall('OrganisationProfile', 'findFirst', {
        where: { orgId: ORG },
        select: { paymentInstructions: true },
      }),
    ).toThrow('the select names paymentInstructions');
  });

  it('refuses writing the Dodo mirror from an admin route', () => {
    expect(() =>
      assertAdminCall('Subscription', 'update', {
        where: { id: 's' },
        data: { dodoStatus: 'active' },
        select: { id: true },
      }),
    ).toThrow('the data names dodoStatus');
  });
});

describe('the admin auth client', () => {
  it('reaches admin sessions and staff credentials', () => {
    expect(() =>
      assertAllowedOperation(ADMIN_AUTH_MODEL_OPERATIONS, 'PlatformSession', 'findUnique'),
    ).not.toThrow();
  });

  it.each(['Session', 'User', 'Organisation', 'Membership'])(
    'refuses %s, which is customer data',
    (model) => {
      expect(() =>
        assertAllowedOperation(ADMIN_AUTH_MODEL_OPERATIONS, model, 'findUnique'),
      ).toThrow(TenantScopeError);
    },
  );
});
