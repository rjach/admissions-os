import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createOrganisation } from '../../test/auth-harness';
import { requireOrgId, runWithContext } from '../context';
import { createDatabase, type Database } from '../db/database';
import { createLogger } from '../logger';
import {
  createJobRegistry,
  defineJob,
  handleJob,
  JobError,
  type JobContext,
  type JobFailureHook,
  type JobPayload,
} from './job-definition';
import { enqueueJob } from './job-queue';
import { createJobRunner, DEFAULT_JOB_RUNNER_OPTIONS } from './job-runner';
import { systemActor } from './system-actor';

/**
 * The job runner against the real MongoDB. Proves what the in-memory fake
 * cannot: that two workers racing for the same jobs never both run one (the
 * claim is a compare-and-set inside a transaction, because Prisma's
 * conditional updateMany alone is not atomic on MongoDB), and that a job runs
 * scoped to its own organisation through the real tenant client.
 */

const PROBE = defineJob({
  kind: 'synthetic.probe',
  payloadIds: ['studentId'],
  resourceType: 'student',
  resourceKey: 'studentId',
  maxAttempts: 2,
});

/** Like an export: marked to run while its organisation is suspended. */
const PROBE_WHILE_SUSPENDED = defineJob({
  kind: 'synthetic.probe_suspended',
  payloadIds: ['studentId'],
  resourceType: 'student',
  resourceKey: 'studentId',
  maxAttempts: 2,
  runsWhileSuspended: true,
});

type ProbeContext = JobContext<JobPayload<'studentId'>>;

let db: Database;
let orgA = '';
let orgB = '';

function objectId(): string {
  return randomBytes(12).toString('hex');
}

function runnerFor(
  orgIds: string[],
  run: (context: ProbeContext) => Promise<void>,
  workerId = 'worker',
  hooks: { onFailed?: JobFailureHook<JobPayload<'studentId'>> } = {},
) {
  const faults: unknown[] = [];
  const runner = createJobRunner(
    {
      db,
      jobs: createJobRegistry([handleJob(PROBE, run, hooks)]),
      logger: createLogger({ level: 'silent', pretty: false }),
      reportError: (error) => {
        faults.push(error);
        return Promise.resolve();
      },
      clock: () => new Date(),
      organisationIds: () => Promise.resolve(orgIds),
    },
    { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId },
  );
  return { runner, faults };
}

async function enqueue(orgId: string, count: number): Promise<string[]> {
  return runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
    db.tenant.$transaction(async (transaction) => {
      const ids: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const { jobId } = await enqueueJob(
          transaction,
          { orgId, userId: null, requestId: 'test' },
          PROBE,
          { studentId: objectId() },
          new Date(Date.now() - 1_000),
        );
        ids.push(jobId);
      }
      return ids;
    }),
  );
}

async function jobsOf(orgId: string, ids: string[]) {
  return runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
    db.tenant.job.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, attempts: true, lastErrorCode: true, leaseOwner: true },
    }),
  );
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  orgA = await createOrganisation(db, 'jobs-a');
  orgB = await createOrganisation(db, 'jobs-b');
});

afterAll(async () => {
  await db.disconnect();
});

describe('two workers', () => {
  it('never run the same job twice when they race for many jobs', async () => {
    const ids = await enqueue(orgA, 12);
    const runs: string[] = [];
    const work = async (context: ProbeContext) => {
      runs.push(context.job.id);
      await sleep(5);
    };
    const first = runnerFor([orgA], work, 'worker-1');
    const second = runnerFor([orgA], work, 'worker-2');
    const counts = await Promise.all([first.runner.runDue(), second.runner.runDue()]);

    expect(counts[0] + counts[1]).toBe(ids.length);
    expect([...runs].sort()).toEqual([...ids].sort());
    const stored = await jobsOf(orgA, ids);
    expect(stored.every((job) => job.status === 'succeeded' && job.attempts === 1)).toBe(true);
    expect([...first.faults, ...second.faults]).toEqual([]);
  });

  it('never run one job twice when many workers race for it', async () => {
    const [id] = await enqueue(orgA, 1);
    const runs: string[] = [];
    const workers = Array.from({ length: 6 }, (_, index) =>
      runnerFor(
        [orgA],
        (context) => {
          runs.push(context.job.id);
          return sleep(20);
        },
        `worker-${String(index)}`,
      ),
    );
    await Promise.all(workers.map(({ runner }) => runner.runDue()));
    expect(runs).toEqual([id]);
  });
});

describe('tenant isolation', () => {
  it('runs a job in its own organisation’s context only', async () => {
    const [id] = await enqueue(orgA, 1);
    const seen: string[] = [];
    const { runner } = runnerFor([orgA], (context) => {
      seen.push(requireOrgId('test'), context.job.orgId);
      return Promise.resolve();
    });
    await runner.runDue();
    expect(seen).toEqual([orgA, orgA]);
    expect((await jobsOf(orgA, [id ?? '']))[0]?.status).toBe('succeeded');
  });

  it('a worker polling B never claims A’s job', async () => {
    const ids = await enqueue(orgA, 1);
    const { runner } = runnerFor([orgB], () => Promise.resolve());
    expect(await runner.runDue()).toBe(0);
    expect((await jobsOf(orgA, ids))[0]?.status).toBe('queued');
    // Leave nothing due for later tests in A.
    await runnerFor([orgA], () => Promise.resolve()).runner.runDue();
  });

  it('a job for A cannot read B’s records through its client', async () => {
    const studentOfB = await runWithContext({ requestId: 'test', actor: systemActor(orgB) }, () =>
      db.tenant.branch.create({ data: { orgId: orgB, name: 'Synthetic B' }, select: { id: true } }),
    );
    await enqueue(orgA, 1);
    let found: unknown = 'not asked';
    const { runner } = runnerFor([orgA], async (context) => {
      found = await context.db.branch.findFirst({
        where: { id: studentOfB.id },
        select: { id: true },
      });
    });
    await runner.runDue();
    expect(found).toBeNull();
  });

  it('a job for A that tries to write into B fails at once and is reported', async () => {
    const ids = await enqueue(orgA, 1);
    const { runner, faults } = runnerFor([orgA], async (context) => {
      await context.db.branch.create({
        data: { orgId: orgB, name: 'Synthetic planted' },
        select: { id: true },
      });
    });
    await runner.runDue();
    expect(await jobsOf(orgA, ids)).toEqual([
      expect.objectContaining({ status: 'failed', attempts: 1, lastErrorCode: 'tenant_scope' }),
    ]);
    expect(faults).toHaveLength(1);
  });
});

describe('leases', () => {
  it('takes over a job whose worker stopped renewing its lease', async () => {
    const ids = await enqueue(orgA, 1);
    const id = ids[0] ?? '';
    await runWithContext({ requestId: 'test', actor: systemActor(orgA) }, () =>
      db.tenant.job.updateMany({
        where: { id },
        data: {
          status: 'running',
          attempts: 1,
          leaseOwner: 'dead-worker:lease',
          leaseExpiresAt: new Date(Date.now() - 1_000),
        },
      }),
    );
    const { runner } = runnerFor([orgA], () => Promise.resolve());
    expect(await runner.runDue()).toBe(1);
    expect(await jobsOf(orgA, ids)).toEqual([
      expect.objectContaining({ status: 'succeeded', attempts: 2, leaseOwner: null }),
    ]);
  });

  it('leaves a job whose lease is still held', async () => {
    const ids = await enqueue(orgA, 1);
    const id = ids[0] ?? '';
    await runWithContext({ requestId: 'test', actor: systemActor(orgA) }, () =>
      db.tenant.job.updateMany({
        where: { id },
        data: {
          status: 'running',
          attempts: 1,
          leaseOwner: 'live-worker:lease',
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      }),
    );
    const { runner } = runnerFor([orgA], () => Promise.resolve());
    expect(await runner.runDue()).toBe(0);
    expect((await jobsOf(orgA, ids))[0]?.leaseOwner).toBe('live-worker:lease');
  });

  it('commits a handler’s change and the job’s end together, or neither', async () => {
    const ids = await enqueue(orgA, 1);
    const { runner } = runnerFor([orgA], async (context) => {
      await context.db.$transaction(async (transaction) => {
        await transaction.branch.create({
          data: { orgId: orgA, name: 'Synthetic lease-lost' },
          select: { id: true },
        });
        // Another worker took the job meanwhile: this worker's end must roll back its change.
        await transaction.job.updateMany({
          where: { id: context.job.id },
          data: { leaseOwner: 'other-worker:lease' },
        });
        await context.completeIn(transaction);
      });
    });
    await runner.runDue();
    const branches = await runWithContext({ requestId: 'test', actor: systemActor(orgA) }, () =>
      db.tenant.branch.count({ where: { name: 'Synthetic lease-lost' } }),
    );
    expect(branches).toBe(0);
    expect((await jobsOf(orgA, ids))[0]?.status).toBe('running');
  });
});

describe('a job that fails for good', () => {
  const failWithNoRetry = () => Promise.reject(new JobError('synthetic_final', false));
  const branchesNamed = (name: string) =>
    runWithContext({ requestId: 'test', actor: systemActor(orgA) }, () =>
      db.tenant.branch.count({ where: { name } }),
    );

  it('commits the kind’s record of the failure with the job’s end', async () => {
    const ids = await enqueue(orgA, 1);
    const { runner } = runnerFor([orgA], failWithNoRetry, 'worker', {
      onFailed: async (context, transaction) => {
        await transaction.branch.create({
          data: { orgId: context.job.orgId, name: `Synthetic failed ${context.job.id}` },
          select: { id: true },
        });
      },
    });
    await runner.runDue();
    expect((await jobsOf(orgA, ids))[0]?.status).toBe('failed');
    expect(await branchesNamed(`Synthetic failed ${ids[0] ?? ''}`)).toBe(1);
  });

  it('rolls the record back when it cannot finish, ends the job anyway and reports it', async () => {
    const ids = await enqueue(orgA, 1);
    const { runner, faults } = runnerFor([orgA], failWithNoRetry, 'worker', {
      onFailed: async (context, transaction) => {
        await transaction.branch.create({
          data: { orgId: context.job.orgId, name: `Synthetic half ${context.job.id}` },
          select: { id: true },
        });
        throw new Error('synthetic hook failure');
      },
    });
    await runner.runDue();
    expect((await jobsOf(orgA, ids))[0]).toMatchObject({
      status: 'failed',
      lastErrorCode: 'synthetic_final',
    });
    expect(await branchesNamed(`Synthetic half ${ids[0] ?? ''}`)).toBe(0);
    expect(faults).toHaveLength(1);
  });
});

describe('a suspended organisation', () => {
  async function setStatus(orgId: string, status: 'active' | 'suspended') {
    await db.global.organisation.update({
      where: { id: orgId },
      data: { status },
      select: { id: true },
    });
  }

  async function enqueueKind(orgId: string, definition: typeof PROBE): Promise<string> {
    return runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
      db.tenant.$transaction(async (transaction) => {
        const { jobId } = await enqueueJob(
          transaction,
          { orgId, userId: null, requestId: 'test' },
          definition,
          { studentId: objectId() },
          new Date(Date.now() - 1_000),
        );
        return jobId;
      }),
    );
  }

  function bothKinds(orgId: string, ran: string[]) {
    return createJobRunner(
      {
        db,
        jobs: createJobRegistry([
          handleJob(PROBE, (context) => {
            ran.push(context.job.kind);
            return Promise.resolve();
          }),
          handleJob(PROBE_WHILE_SUSPENDED, (context) => {
            ran.push(context.job.kind);
            return Promise.resolve();
          }),
        ]),
        logger: createLogger({ level: 'silent', pretty: false }),
        reportError: () => Promise.resolve(),
        clock: () => new Date(),
        organisationIds: () => Promise.resolve([orgId]),
      },
      { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId: 'worker-suspended' },
    );
  }

  it('runs only the marked kind while suspended, and the parked one after a restore', async () => {
    const orgId = await createOrganisation(db, 'jobs-suspended');
    await setStatus(orgId, 'suspended');
    const parked = await enqueueKind(orgId, PROBE);
    const marked = await enqueueKind(orgId, PROBE_WHILE_SUSPENDED);
    const ran: string[] = [];
    const runner = bothKinds(orgId, ran);

    expect(await runner.runDue()).toBe(1);
    expect(ran).toEqual([PROBE_WHILE_SUSPENDED.kind]);
    const whileSuspended = await jobsOf(orgId, [parked, marked]);
    expect(whileSuspended.find((job) => job.id === parked)?.status).toBe('queued');
    expect(whileSuspended.find((job) => job.id === marked)?.status).toBe('succeeded');

    await setStatus(orgId, 'active');
    expect(await runner.runDue()).toBe(1);
    expect(ran).toEqual([PROBE_WHILE_SUSPENDED.kind, PROBE.kind]);
    expect((await jobsOf(orgId, [parked]))[0]?.status).toBe('succeeded');
  });
});
