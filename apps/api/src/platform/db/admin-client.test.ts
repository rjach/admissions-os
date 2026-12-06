import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_AUTH_MODEL_OPERATIONS,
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
    ['select', { select: { id: true, passwordHash: true } }],
    ['where', { where: { inviteTokenHash: 'x' }, select: { id: true } }],
    ['nested where', { where: { OR: [{ lockedUntil: null }] }, select: { id: true } }],
    ['orderBy', { select: { id: true }, orderBy: { failedSignInCount: 'asc' } }],
  ])('refuses a staff read that names a credential in %s', (_part, args) => {
    expect(() => assertAdminCall('PlatformStaff', 'findMany', args)).toThrow(/credential/);
  });

  it('refuses a staff write that sets a credential', () => {
    expect(() =>
      assertAdminCall('PlatformStaff', 'update', {
        where: { id: 'a' },
        data: { totpSecretEncrypted: 'x' },
        select: { id: true },
      }),
    ).toThrow(/credential/);
  });

  it('refuses a staff read without select, which would return every field', () => {
    expect(() => assertAdminCall('PlatformStaff', 'findMany', {})).toThrow(/must name its fields/);
  });

  it('refuses include on a model with credentials', () => {
    expect(() =>
      assertAdminCall('User', 'findMany', { select: { id: true }, include: { x: true } }),
    ).toThrow(/select only/);
  });

  it('refuses reading a membership invite hash', () => {
    expect(() =>
      assertAdminCall('Membership', 'findFirst', { select: { inviteTokenHash: true } }),
    ).toThrow(/credential/);
  });

  it('allows the owner contact read', () => {
    expect(() =>
      assertAdminCall('User', 'findUnique', {
        where: { id: 'a' },
        select: { name: true, email: true },
      }),
    ).not.toThrow();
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
