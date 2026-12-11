import { vi, type Mock } from 'vitest';
import type { Database } from '../platform/db/database';

type FakeModel = Record<string, Mock>;

/**
 * A stand-in tenant client where every model and every operation exists and
 * resolves to null (counts to 0, lists to []) until a test says otherwise.
 * The one exception: an organisation looked up by ID is found, and active.
 * Transactions run inline on the same fakes. For route tests of modules that
 * touch many models.
 */
export function flexibleFakeDatabase() {
  const models = new Map<string, FakeModel>();

  function defaultFor(operation: string): unknown {
    if (operation === 'count') return 0;
    if (operation === 'findMany' || operation === 'groupBy') return [];
    if (operation === 'updateMany' || operation === 'createMany') return { count: 1 };
    return null;
  }

  function model(name: string): FakeModel {
    const existing = models.get(name);
    if (existing) return existing;
    const operations = new Map<string, Mock>();
    const created: FakeModel = new Proxy(
      {},
      {
        get(_target, operation: string) {
          const known = operations.get(operation);
          if (known) return known;
          const fake = vi.fn().mockResolvedValue(defaultFor(operation));
          operations.set(operation, fake);
          return fake;
        },
      },
    );
    models.set(name, created);
    return created;
  }

  const transaction = vi.fn();
  const tenant: Record<string, FakeModel> = new Proxy(
    {},
    {
      get(_target, name: string) {
        if (name === '$transaction') return transaction;
        return model(name);
      },
    },
  );
  transaction.mockImplementation((work: (client: unknown) => Promise<unknown>) => work(tenant));

  const directory = { user: model('User'), organisation: model('Organisation') };
  // The portal pipeline reads the organisation's status before a change: active unless a test says otherwise.
  directory.organisation.findUnique?.mockResolvedValue({ status: 'active' });
  const db = {
    tenant,
    global: directory,
    directory,
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, tenant, directory };
}

/** The audit actions written through a flexible fake, in order, single and batched. */
export function auditActionsOf(tenant: Record<string, FakeModel>): string[] {
  const audit = tenant.auditEvent;
  if (!audit) return [];
  const single = (audit.create?.mock.calls ?? []).map(
    (call: unknown[]) => (call[0] as { data: { action: string } }).data.action,
  );
  const batched = (audit.createMany?.mock.calls ?? []).flatMap((call: unknown[]) =>
    (call[0] as { data: { action: string }[] }).data.map((row) => row.action),
  );
  return [...single, ...batched];
}
