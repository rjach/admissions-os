import type { OrganisationStatus } from '@aos/shared';
import { vi, type Mock } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { StaffSessionActor } from '../platform/auth/session';
import type { Actor } from '../platform/context';
import type { Database } from '../platform/db/database';
import { buildApp } from '../platform/http/app';
import type { RegisteredRoute } from '../platform/http/route';
import { createLogger } from '../platform/logger';
import { sessionOf } from './session-actor';

export const TEST_WEB_ORIGIN = 'http://localhost:5173';
/** Changes are accepted only from the web app's origin. */
export const FROM_WEB_APP = { origin: TEST_WEB_ORIGIN };

type FakeModel = Record<string, Mock>;

function fakeModel(...operations: string[]): FakeModel {
  return Object.fromEntries(operations.map((name) => [name, vi.fn().mockResolvedValue(null)]));
}

/**
 * A stand-in for both database clients. Every operation resolves to null
 * until a test says otherwise. Transactions run inline on the same fakes.
 */
export function fakeDatabase() {
  const tenant = {
    membership: fakeModel('findFirst', 'findUnique', 'findMany', 'create', 'update', 'updateMany'),
    branch: fakeModel('count'),
    // The owner's settings: allowed email domains for invites. No profile until a test adds one.
    organisationProfile: fakeModel('findFirst'),
    // Support requests waiting for the owner, counted on the owner's session read.
    supportAccessRequest: fakeModel('count'),
    auditEvent: fakeModel('create'),
    emailOutbox: fakeModel('create', 'findUnique', 'findMany', 'updateMany', 'deleteMany'),
    $transaction: vi.fn(),
  };
  tenant.$transaction.mockImplementation((work: (transaction: unknown) => Promise<unknown>) =>
    work(tenant),
  );
  const global = {
    user: fakeModel('findUnique', 'findMany', 'create', 'update', 'updateMany'),
    session: fakeModel('findUnique', 'create', 'update', 'updateMany'),
    organisation: fakeModel('findUnique', 'findMany'),
  };
  // The directory is a narrowed view of the same global models, so it shares their fakes.
  const directory = { user: global.user, organisation: global.organisation };
  const db = {
    tenant,
    global,
    directory,
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, tenant, global };
}

/** The audit actions written through the fake, in order. */
export function auditedActions(tenant: { auditEvent: FakeModel }): unknown[] {
  const create = tenant.auditEvent.create;
  if (!create) return [];
  return create.mock.calls.map((call: unknown[]) => {
    const argument = call[0] as { data: { action: string } };
    return argument.data.action;
  });
}

/**
 * The real app and pipeline, with a fixed actor (or nobody) and the given
 * routes. The actor's organisation is active unless the test says otherwise.
 */
export function appWith(
  routes: readonly RegisteredRoute[],
  actor: Actor | StaffSessionActor | null,
  db: Database,
  organisationStatus: OrganisationStatus = 'active',
): Promise<FastifyInstance> {
  return buildApp({
    env: { WEB_ORIGIN: TEST_WEB_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: createLogger({ level: 'silent', pretty: false }),
    db,
    resolveSession: () => Promise.resolve(sessionOf(actor, organisationStatus)),
    routes,
  });
}
