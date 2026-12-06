import { describe, expect, it } from 'vitest';
import { assertDirectoryCall, DIRECTORY_MODELS } from './directory-scope';
import { TenantScopeError } from './tenant-scope';

/**
 * The directory is the only view of global models a route handler gets. It
 * must never reach sessions or credentials: those stay inside platform/auth.
 */

describe('assertDirectoryCall', () => {
  it('lists only organisations and users', () => {
    expect([...DIRECTORY_MODELS].sort()).toEqual(['Organisation', 'User']);
  });

  it.each([
    ['a user by email', 'User', 'findUnique', { where: { email: 'e' }, select: { id: true } }],
    [
      'users by id',
      'User',
      'findMany',
      { where: { id: { in: ['a'] } }, select: { id: true, email: true } },
    ],
    [
      'a new user',
      'User',
      'create',
      { data: { email: 'e', membershipOrgIds: [] }, select: { id: true } },
    ],
    [
      'an organisation added to a user',
      'User',
      'update',
      { where: { id: 'a' }, data: { membershipOrgIds: { push: 'o' } }, select: { id: true } },
    ],
    [
      'organisation names',
      'Organisation',
      'findMany',
      { where: { id: { in: ['o'] } }, select: { id: true, name: true } },
    ],
    [
      'a filter with AND and OR',
      'User',
      'findMany',
      { where: { AND: [{ email: 'e' }], OR: [{ id: 'a' }] }, select: { id: true } },
    ],
    [
      'an order given as a list of readable fields',
      'User',
      'findMany',
      { orderBy: [{ email: 'asc' }, { id: 'asc' }], select: { id: true } },
    ],
    [
      'a cursor on the id',
      'User',
      'findMany',
      { cursor: { id: 'a' }, take: 10, select: { id: true } },
    ],
  ])('allows reading or writing %s', (_case, model, operation, args) => {
    expect(() => assertDirectoryCall(model, operation, args)).not.toThrow();
  });

  it.each([
    ['sessions', 'Session', 'findUnique', { where: { tokenHash: 'h' }, select: { id: true } }],
    ['tenant data', 'Membership', 'findMany', { select: { id: true } }],
    [
      'a password hash in a select',
      'User',
      'findUnique',
      { where: { id: 'a' }, select: { passwordHash: true } },
    ],
    ['a TOTP secret in a select', 'User', 'findMany', { select: { totpSecretEncrypted: true } }],
    [
      'a credential in a filter',
      'User',
      'findMany',
      { where: { passwordHash: { not: null } }, select: { id: true } },
    ],
    [
      'a credential nested in a filter',
      'User',
      'findMany',
      { where: { OR: [{ lockedUntil: null }] }, select: { id: true } },
    ],
    ['a read without a select', 'User', 'findUnique', { where: { id: 'a' } }],
    ['a write without a select', 'User', 'create', { data: { email: 'e' } }],
    [
      'a credential write',
      'User',
      'update',
      { where: { id: 'a' }, data: { passwordHash: 'x' }, select: { id: true } },
    ],
    [
      'a lockout reset',
      'User',
      'update',
      { where: { id: 'a' }, data: { failedSignInCount: 0 }, select: { id: true } },
    ],
    [
      'a write to an organisation',
      'Organisation',
      'update',
      { where: { id: 'o' }, data: { name: 'n' }, select: { id: true } },
    ],
    ['a delete', 'User', 'delete', { where: { id: 'a' }, select: { id: true } }],
    ['a bulk update', 'User', 'updateMany', { where: { id: 'a' }, data: { email: 'e' } }],
    [
      'a relation include',
      'User',
      'findMany',
      { select: { id: true }, include: { sessions: true } },
    ],
    [
      'a credential in an order given as a list',
      'User',
      'findMany',
      { orderBy: [{ id: 'asc' }, { passwordHash: 'asc' }], select: { id: true } },
    ],
    [
      'a credential in a cursor',
      'User',
      'findMany',
      { cursor: { id: 'a', lockedUntil: null }, select: { id: true } },
    ],
  ])('refuses %s', (_case, model, operation, args) => {
    expect(() => assertDirectoryCall(model, operation, args)).toThrow(TenantScopeError);
  });
});
