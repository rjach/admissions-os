import { randomBytes } from 'node:crypto';
import { requireOrgId } from '../platform/context';
import type { Database } from '../platform/db/database';

/**
 * An in-memory job collection behind a stand-in tenant client, for the job
 * runner's unit tests. Like the real client, every call reads the organisation
 * from the context and sees only that organisation's rows. It understands the
 * filters and updates the queue uses: equality, `lt`, `lte`, `gt`, `in`, `OR`,
 * `AND`, `increment` and `decrement`. Real MongoDB behaviour, including write
 * conflicts between workers, is proved in the integration tests.
 */

export interface FakeJobRow {
  id: string;
  orgId: string;
  kind: string;
  payload: unknown;
  resourceType: string;
  resourceId: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  attempts: number;
  maxAttempts: number;
  runAfter: Date;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  lastErrorCode: string | null;
  enqueuedByUserId: string | null;
  requestId: string;
  finishedAt: Date | null;
}

type Where = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

function compare(actual: unknown, condition: unknown): boolean {
  if (!isRecord(condition)) {
    if (condition instanceof Date)
      return actual instanceof Date && actual.getTime() === condition.getTime();
    return actual === condition;
  }
  return Object.entries(condition).every(([operator, expected]) => {
    switch (operator) {
      case 'lt':
        return actual instanceof Date && expected instanceof Date && actual < expected;
      case 'lte':
        return actual instanceof Date && expected instanceof Date && actual <= expected;
      case 'gt':
        return typeof actual === 'string' && typeof expected === 'string' && actual > expected;
      case 'in':
        return Array.isArray(expected) && expected.includes(actual);
      default:
        throw new Error(`Fake job database: unsupported operator ${operator}`);
    }
  });
}

function matches(row: Record<string, unknown>, where: Where | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'OR') return (condition as Where[]).some((part) => matches(row, part));
    if (key === 'AND') return (condition as Where[]).every((part) => matches(row, part));
    return compare(row[key], condition);
  });
}

function applyUpdate(row: FakeJobRow, data: Record<string, unknown>): void {
  const target = row as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(data)) {
    if (isRecord(value) && 'increment' in value) {
      target[key] = (target[key] as number) + (value.increment as number);
    } else if (isRecord(value) && 'decrement' in value) {
      target[key] = (target[key] as number) - (value.decrement as number);
    } else {
      target[key] = value;
    }
  }
}

function pick(
  row: FakeJobRow,
  select: Record<string, boolean> | undefined,
): Record<string, unknown> {
  if (!select) return { ...row };
  return Object.fromEntries(
    Object.keys(select).map((key) => [key, (row as unknown as Record<string, unknown>)[key]]),
  );
}

export function objectId(): string {
  return randomBytes(12).toString('hex');
}

/**
 * @param organisations - Active organisation IDs the directory lists
 * @param suspended - Suspended organisation IDs the directory also lists
 * @returns The fake database, its rows, and a way to suspend or restore an organisation
 */
export function createFakeJobDatabase(organisations: string[], suspended: string[] = []) {
  const statuses = new Map<string, 'active' | 'suspended'>([
    ...organisations.map((id) => [id, 'active'] as const),
    ...suspended.map((id) => [id, 'suspended'] as const),
  ]);
  const rows: FakeJobRow[] = [];
  const visible = () => {
    const orgId = requireOrgId('Job');
    return rows.filter((row) => row.orgId === orgId);
  };

  const job = {
    findFirst: (args: {
      where?: Where;
      orderBy?: { runAfter?: 'asc' };
      select?: Record<string, boolean>;
    }) => {
      const found = visible()
        .filter((row) => matches(row as unknown as Record<string, unknown>, args.where))
        .sort((a, b) => a.runAfter.getTime() - b.runAfter.getTime())[0];
      return Promise.resolve(found ? pick(found, args.select) : null);
    },
    findMany: (args: { where?: Where; select?: Record<string, boolean> }) =>
      Promise.resolve(
        visible()
          .filter((row) => matches(row as unknown as Record<string, unknown>, args.where))
          .reverse()
          .map((row) => pick(row, args.select)),
      ),
    updateMany: (args: { where?: Where; data: Record<string, unknown> }) => {
      const matched = visible().filter((row) =>
        matches(row as unknown as Record<string, unknown>, args.where),
      );
      for (const row of matched) applyUpdate(row, args.data);
      return Promise.resolve({ count: matched.length });
    },
    create: (args: {
      data: Omit<
        FakeJobRow,
        | 'id'
        | 'status'
        | 'attempts'
        | 'leaseOwner'
        | 'leaseExpiresAt'
        | 'lastErrorCode'
        | 'finishedAt'
      >;
      select?: Record<string, boolean>;
    }) => {
      const orgId = requireOrgId('Job');
      if (args.data.orgId !== orgId) throw new Error('Fake job database: another organisation');
      const row: FakeJobRow = {
        id: objectId(),
        status: 'queued',
        attempts: 0,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastErrorCode: null,
        finishedAt: null,
        ...args.data,
      };
      rows.push(row);
      return Promise.resolve(pick(row, args.select));
    },
  };

  /** Per-organisation schedule rows for recurring jobs: a version that every scheduling change bumps. */
  const schedules = new Map<string, number>();
  const jobSchedule = {
    upsert: (args: { where: { orgId_kind: { orgId: string; kind: string } } }) => {
      const orgId = requireOrgId('JobSchedule');
      const { kind } = args.where.orgId_kind;
      if (args.where.orgId_kind.orgId !== orgId) {
        throw new Error('Fake job database: another organisation');
      }
      const key = `${orgId}:${kind}`;
      schedules.set(key, (schedules.get(key) ?? 0) + 1);
      return Promise.resolve({ id: key });
    },
  };

  const tenant: Record<string, unknown> = { job, jobSchedule };
  tenant.$transaction = (work: (client: unknown) => Promise<unknown>) => work(tenant);

  const directory = {
    organisation: {
      findMany: (args: { where?: Where; take?: number }) =>
        Promise.resolve(
          [...statuses]
            .map(([id, status]) => ({ id, status }))
            .filter((organisation) => matches(organisation, args.where))
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, args.take),
        ),
    },
  };

  /** Suspends or restores an organisation, as the admin portal would. */
  function setStatus(orgId: string, status: 'active' | 'suspended'): void {
    statuses.set(orgId, status);
  }

  /** Adds a queued job directly, as a route's transaction would. */
  function seed(
    row: Partial<FakeJobRow> & Pick<FakeJobRow, 'orgId' | 'kind' | 'payload'>,
  ): FakeJobRow {
    const created: FakeJobRow = {
      id: objectId(),
      resourceType: 'document',
      resourceId: objectId(),
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      runAfter: new Date(0),
      leaseOwner: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      enqueuedByUserId: null,
      requestId: 'synthetic-request',
      finishedAt: null,
      ...row,
    };
    rows.push(created);
    return created;
  }

  const db = { tenant, directory } as unknown as Pick<Database, 'tenant' | 'directory'>;
  return { db, rows, seed, tenant, schedules, setStatus };
}
