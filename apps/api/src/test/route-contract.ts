import { PERMISSIONS, ROLES, type Action, type Role } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import type { StaffSessionActor } from '../platform/auth/session';
import type { Actor } from '../platform/context';
import type { RegisteredRoute } from '../platform/http/route';
import { appWith, FROM_WEB_APP } from './fake-app';
import { auditActionsOf, flexibleFakeDatabase } from './fake-tenant';
import { supportSessionActor } from './session-actor';

export const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
export const ACTOR_USER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
/** The acting person's membership ID. */
export const ME = 'cccccccccccccccccccccccc';
export const BRANCH = 'dddddddddddddddddddddddd';
export const RECORD = 'eeeeeeeeeeeeeeeeeeeeeeee';
export const OTHER_MEMBER = 'ffffffffffffffffffffffff';
/** An approved support access request, for a support session in a route test. */
export const SUPPORT_REQUEST = '999999999999999999999999';

/** Admissions OS support reading ORG in a support session that ends far in the future. */
export function supportInOrg(): StaffSessionActor {
  return supportSessionActor(ORG, SUPPORT_REQUEST, new Date('2099-01-01T00:00:00Z'));
}

export type Fake = ReturnType<typeof flexibleFakeDatabase>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export function actorAs(role: Role, branchIds: string[] = [BRANCH]): Actor {
  return { userId: ACTOR_USER, orgId: ORG, role, branchIds };
}

/** A fake whose acting person is an active member with ID ME. */
export function fakeWithMember(): Fake {
  const fake = flexibleFakeDatabase();
  fake.tenant.membership?.findFirst?.mockImplementation((args: { where?: { userId?: string } }) =>
    Promise.resolve(args.where?.userId === ACTOR_USER ? { id: ME } : null),
  );
  return fake;
}

export async function call(
  routes: readonly RegisteredRoute[],
  fake: Fake,
  actor: Actor | StaffSessionActor | null,
  request: { method: Method; url: string; body?: unknown },
) {
  const app = await appWith(routes, actor, fake.db);
  return app.inject({
    method: request.method,
    url: `/api${request.url}`,
    headers: FROM_WEB_APP,
    ...(request.body === undefined ? {} : { payload: request.body as Record<string, unknown> }),
  });
}

export interface RouteContract {
  name: string;
  method: Method;
  url: string;
  action: Action;
  body?: unknown;
  /** A request that fails validation, and a value from it that must not come back. */
  invalid?: { url?: string; body?: unknown; echo: string };
  /** True when the route reads a record by ID: with nothing stored, it answers not_found. */
  readsRecord?: boolean;
}

/**
 * The tests every route needs (`.claude/rules/testing.md`, "New route"):
 * no session, each role outside the matrix, invalid input without echo, and
 * a record that is not there (as one in another organisation looks).
 */
export function describeRouteContracts(
  routes: readonly RegisteredRoute[],
  contracts: readonly RouteContract[],
): void {
  describe.each(contracts)('$name', (contract) => {
    const request = { method: contract.method, url: contract.url, body: contract.body };
    const allowed: readonly Role[] = PERMISSIONS[contract.action];
    const refused = ROLES.filter((role) => !allowed.includes(role));
    const firstAllowed = allowed[0] ?? 'owner';

    it('refuses a request with no session', async () => {
      const response = await call(routes, fakeWithMember(), null, request);
      expect(response.statusCode).toBe(401);
    });

    if (refused.length > 0) {
      it.each(refused)('refuses %s, a role the matrix does not list', async (role) => {
        const fake = fakeWithMember();
        const response = await call(routes, fake, actorAs(role), request);
        expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
        expect(auditActionsOf(fake.tenant)).toEqual([]);
      });
    }

    const invalid = contract.invalid;
    if (invalid) {
      it('rejects invalid input without echoing it', async () => {
        const response = await call(routes, fakeWithMember(), actorAs(firstAllowed), {
          method: contract.method,
          url: invalid.url ?? contract.url,
          body: invalid.body ?? contract.body,
        });
        expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
        expect(response.body).not.toContain(invalid.echo);
      });
    }

    if (contract.readsRecord) {
      it('answers not_found for a record it cannot load, as for another organisation', async () => {
        const fake = fakeWithMember();
        const response = await call(routes, fake, actorAs('owner'), request);
        expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
        expect(auditActionsOf(fake.tenant)).toEqual([]);
      });
    }
  });
}
