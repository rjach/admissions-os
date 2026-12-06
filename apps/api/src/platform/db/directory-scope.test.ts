import { describe, expect, it } from 'vitest';
import { assertDirectoryCall, DIRECTORY_MODELS } from './directory-scope';
import { TenantScopeError } from './tenant-scope';

/**
 * The directory is the only view of global models a route handler gets. It
 * must never reach sessions or credentials: those stay inside platform/auth.
 */

const ACTOR_ORG = 'org-of-the-actor';
const OTHER_ORG = 'org-of-someone-else';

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
      'a new user, created by the actor’s organisation',
      'User',
      'create',
      {
        data: { email: 'e', membershipOrgIds: [ACTOR_ORG], createdByOrgId: ACTOR_ORG },
        select: { id: true },
      },
    ],
    [
      'the actor’s organisation added to a user',
      'User',
      'update',
      {
        where: { id: 'a' },
        data: { membershipOrgIds: { push: ACTOR_ORG } },
        select: { id: true },
      },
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
    expect(() => assertDirectoryCall(model, operation, args, ACTOR_ORG)).not.toThrow();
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
    expect(() => assertDirectoryCall(model, operation, args, ACTOR_ORG)).toThrow(TenantScopeError);
  });

  const byId = { where: { id: 'a' }, select: { id: true } };

  it.each([
    ['a changed email', { email: 'e' }],
    ['a changed creating organisation', { createdByOrgId: ACTOR_ORG }],
    ['another organisation pushed', { membershipOrgIds: { push: OTHER_ORG } }],
    ['a list of organisations pushed', { membershipOrgIds: { push: [ACTOR_ORG] } }],
    ['the organisation list replaced', { membershipOrgIds: { set: [ACTOR_ORG] } }],
    ['the organisation list overwritten', { membershipOrgIds: [ACTOR_ORG] }],
    ['a push with another field beside it', { membershipOrgIds: { push: ACTOR_ORG }, email: 'e' }],
    ['no data', {}],
  ])('refuses an update with %s', (_case, data) => {
    expect(() => assertDirectoryCall('User', 'update', { ...byId, data }, ACTOR_ORG)).toThrow(
      TenantScopeError,
    );
  });

  it.each([
    [
      'created by another organisation',
      { email: 'e', membershipOrgIds: [ACTOR_ORG], createdByOrgId: OTHER_ORG },
    ],
    [
      'a member of another organisation',
      { email: 'e', membershipOrgIds: [OTHER_ORG], createdByOrgId: ACTOR_ORG },
    ],
    [
      'a member of two organisations',
      { email: 'e', membershipOrgIds: [ACTOR_ORG, OTHER_ORG], createdByOrgId: ACTOR_ORG },
    ],
    ['with no creating organisation', { email: 'e', membershipOrgIds: [ACTOR_ORG] }],
    ['with no email', { membershipOrgIds: [ACTOR_ORG], createdByOrgId: ACTOR_ORG }],
  ])('refuses a new user %s', (_case, data) => {
    expect(() =>
      assertDirectoryCall('User', 'create', { data, select: { id: true } }, ACTOR_ORG),
    ).toThrow(TenantScopeError);
  });

  it('refuses any write outside a tenant context', () => {
    const join = { ...byId, data: { membershipOrgIds: { push: ACTOR_ORG } } };
    expect(() => assertDirectoryCall('User', 'update', join, undefined)).toThrow(TenantScopeError);
  });

  it('refuses data on a read', () => {
    const read = { ...byId, data: { email: 'e' } };
    expect(() => assertDirectoryCall('User', 'findUnique', read, ACTOR_ORG)).toThrow(
      TenantScopeError,
    );
  });
});
