import { describe, expect, it, vi } from 'vitest';
import { createFakeJobDatabase, objectId, type FakeJobRow } from '../../test/fake-job-database';
import { SYSTEM_ACTOR_ID } from '../audit/audit';
import { currentContext, requireOrgId } from '../context';
import { TenantScopeError } from '../db/tenant-scope';
import type { CaptureProductEvent } from '../product-analytics';
import {
  createJobRegistry,
  defineJob,
  handleJob,
  JobError,
  type JobContext,
  type JobFailureHook,
  type JobPayload,
} from './job-definition';
import { createJobRunner, DEFAULT_JOB_RUNNER_OPTIONS, type JobRunnerOptions } from './job-runner';
import type { RecurringJob } from './job-queue';
import { RETRY_BASE_MS } from './retry-policy';

const ORG_A = objectId();
const ORG_B = objectId();
const DOCUMENT = objectId();
const START = new Date('2026-12-06T10:00:00.000Z');

const CHECK = defineJob({
  kind: 'document.check',
  payloadIds: ['documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  maxAttempts: 3,
});

type Run = (context: JobContext<JobPayload<'documentId'>>) => Promise<void>;

class Clock {
  current = START;
  now = () => this.current;
  advance(milliseconds: number) {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}

type OnFailed = JobFailureHook<JobPayload<'documentId'>>;

function setUp(
  run: Run,
  options: Partial<JobRunnerOptions> = {},
  hooks: { onFailed?: OnFailed; captureProductEvent?: CaptureProductEvent } = {},
) {
  const fake = createFakeJobDatabase([ORG_A, ORG_B]);
  const clock = new Clock();
  const reportError = vi.fn(() => Promise.resolve());
  const handler = vi.fn(run);
  const runner = createJobRunner(
    {
      db: fake.db,
      jobs: createJobRegistry([handleJob(CHECK, handler, hooks)]),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      reportError,
      ...(hooks.captureProductEvent ? { captureProductEvent: hooks.captureProductEvent } : {}),
      clock: clock.now,
    },
    { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId: 'worker-test', renewEveryMs: 3_600_000, ...options },
  );
  const seed = (row: Partial<FakeJobRow> = {}) =>
    fake.seed({ orgId: ORG_A, kind: CHECK.kind, payload: { documentId: DOCUMENT }, ...row });
  return { fake, clock, runner, handler, reportError, seed };
}

const succeed: Run = () => Promise.resolve();

describe('claiming and running', () => {
  it('captures a document-processing event once after the job succeeds', async () => {
    const captured: string[] = [];
    const { runner, seed } = setUp(
      succeed,
      {},
      {
        captureProductEvent: (event) =>
          captured.push(`${event.action}:${event.orgId}:${event.requestId}`),
      },
    );
    const job = seed();
    expect(await runner.runDue()).toBe(1);
    expect(await runner.runDue()).toBe(0);
    expect(captured).toEqual([`document.check:${ORG_A}:job:${job.id}`]);
  });
  it('runs a due job once, as the system actor of its own organisation, and marks it succeeded', async () => {
    const seen: { orgId: string; userId: string | undefined; requestId: string | undefined }[] = [];
    const { runner, seed } = setUp(() => {
      seen.push({
        orgId: requireOrgId('test'),
        userId: currentContext()?.actor?.userId,
        requestId: currentContext()?.requestId,
      });
      return Promise.resolve();
    });
    const job = seed();
    expect(await runner.runDue()).toBe(1);
    expect(await runner.runDue()).toBe(0);
    expect(seen).toEqual([{ orgId: ORG_A, userId: SYSTEM_ACTOR_ID, requestId: `job:${job.id}` }]);
    expect(job).toMatchObject({
      status: 'succeeded',
      attempts: 1,
      leaseOwner: null,
      finishedAt: START,
    });
  });

  it('hands the handler the parsed payload and who queued it', async () => {
    const userId = objectId();
    const { runner, seed, handler } = setUp(succeed);
    seed({ enqueuedByUserId: userId });
    await runner.runDue();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { documentId: DOCUMENT }, enqueuedByUserId: userId }),
    );
  });

  it('does not run a job before its time', async () => {
    const { runner, seed, handler, clock } = setUp(succeed);
    seed({ runAfter: new Date(START.getTime() + 1_000) });
    expect(await runner.runDue()).toBe(0);
    clock.advance(1_000);
    expect(await runner.runDue()).toBe(1);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('runs jobs of every organisation, each in its own context', async () => {
    const orgs: string[] = [];
    const { runner, seed } = setUp(() => {
      orgs.push(requireOrgId('test'));
      return Promise.resolve();
    });
    seed();
    seed({ orgId: ORG_B });
    expect(await runner.runDue()).toBe(2);
    expect(orgs.sort()).toEqual([ORG_A, ORG_B].sort());
  });

  it('leaves a job whose lease is still held alone', async () => {
    const { runner, seed, handler } = setUp(succeed);
    const job = seed({
      status: 'running',
      attempts: 1,
      leaseOwner: 'other-worker:lease',
      leaseExpiresAt: new Date(START.getTime() + 1),
    });
    expect(await runner.runDue()).toBe(0);
    expect(handler).not.toHaveBeenCalled();
    expect(job.leaseOwner).toBe('other-worker:lease');
  });

  it('takes over a job whose lease ran out, counting a new attempt', async () => {
    const { runner, seed, handler } = setUp(succeed);
    const job = seed({
      status: 'running',
      attempts: 1,
      leaseOwner: 'dead-worker:lease',
      leaseExpiresAt: new Date(START.getTime() - 1),
    });
    expect(await runner.runDue()).toBe(1);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(job).toMatchObject({ status: 'succeeded', attempts: 2 });
  });

  it('ends a job whose lease ran out on its last attempt without running it', async () => {
    const { runner, seed, handler } = setUp(succeed);
    const job = seed({
      status: 'running',
      attempts: 3,
      leaseOwner: 'dead-worker:lease',
      leaseExpiresAt: new Date(START.getTime() - 1),
    });
    await runner.runDue();
    expect(handler).not.toHaveBeenCalled();
    expect(job).toMatchObject({ status: 'failed', lastErrorCode: 'lease_expired' });
  });

  it('commits the job’s end inside the handler’s own transaction when it asks to', async () => {
    let statusInside: string | undefined;
    const { runner, seed } = setUp(async (context) => {
      await context.db.$transaction(async (transaction) => {
        await context.completeIn(transaction);
      });
      statusInside = job.status;
    });
    const job = seed();
    await runner.runDue();
    expect(statusInside).toBe('succeeded');
    expect(job.status).toBe('succeeded');
  });
});

describe('failures', () => {
  it('retries a failed attempt after a backoff that doubles', async () => {
    const { runner, seed, clock } = setUp(() =>
      Promise.reject(new JobError('check_unfinished', true)),
    );
    const job = seed();
    await runner.runDue();
    expect(job).toMatchObject({
      status: 'queued',
      attempts: 1,
      lastErrorCode: 'check_unfinished',
      leaseOwner: null,
      runAfter: new Date(START.getTime() + RETRY_BASE_MS),
    });
    clock.advance(RETRY_BASE_MS);
    await runner.runDue();
    expect(job.runAfter).toEqual(new Date(clock.now().getTime() + 2 * RETRY_BASE_MS));
  });

  it('marks the job failed once its attempts are used', async () => {
    const { runner, seed, clock, handler } = setUp(() =>
      Promise.reject(new JobError('check_unfinished', true)),
    );
    const job = seed();
    for (let round = 0; round < 5; round += 1) {
      await runner.runDue();
      clock.advance(60 * 60_000);
    }
    expect(handler).toHaveBeenCalledTimes(3);
    expect(job).toMatchObject({ status: 'failed', attempts: 3, lastErrorCode: 'check_unfinished' });
  });

  it('ends at once a failure the handler says will not pass', async () => {
    const { runner, seed, handler } = setUp(() => Promise.reject(new JobError('not_found', false)));
    const job = seed();
    await runner.runDue();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(job).toMatchObject({ status: 'failed', attempts: 1, lastErrorCode: 'not_found' });
  });

  it('reports a failure the handler says a person must put right', async () => {
    const { runner, seed, reportError } = setUp(() =>
      Promise.reject(new JobError('released_unrecorded', false, { report: true })),
    );
    const job = seed();
    await runner.runDue();
    expect(job).toMatchObject({ status: 'failed', lastErrorCode: 'released_unrecorded' });
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('does not report an expected failure', async () => {
    const { runner, seed, reportError } = setUp(() =>
      Promise.reject(new JobError('not_found', false)),
    );
    seed();
    await runner.runDue();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('records only a code for an unexpected error, retries it and reports it', async () => {
    const { runner, seed, reportError } = setUp(() =>
      Promise.reject(new Error('SYNTHETIC-PASSPORT-000 in a message')),
    );
    const job = seed();
    await runner.runDue();
    expect(job).toMatchObject({ status: 'queued', lastErrorCode: 'unexpected' });
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('ends a job at once on a tenant guard error and reports it', async () => {
    const { runner, seed, reportError } = setUp(() =>
      Promise.reject(new TenantScopeError('synthetic')),
    );
    const job = seed();
    await runner.runDue();
    expect(job).toMatchObject({ status: 'failed', attempts: 1, lastErrorCode: 'tenant_scope' });
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('fails closed on a kind nobody registered, running nothing', async () => {
    const { runner, seed, handler } = setUp(succeed);
    const job = seed({ kind: 'synthetic.unknown' });
    await runner.runDue();
    expect(handler).not.toHaveBeenCalled();
    expect(job).toMatchObject({ status: 'failed', lastErrorCode: 'unknown_kind' });
  });

  it.each([
    ['a field the kind does not name', { documentId: DOCUMENT, note: 'SYNTHETIC' }],
    ['a value that is not an ID', { documentId: 'SYNTHETIC-PASSPORT-000' }],
    ['a missing field', {}],
    ['no object at all', 'SYNTHETIC'],
  ])('refuses a payload with %s without running it', async (_case, payload) => {
    const { runner, seed, handler } = setUp(succeed);
    const job = seed({ payload });
    await runner.runDue();
    expect(handler).not.toHaveBeenCalled();
    expect(job).toMatchObject({ status: 'failed', lastErrorCode: 'payload_invalid' });
  });

  it('does not overwrite a job another worker took over after this lease ran out', async () => {
    const { runner, seed } = setUp(() => {
      // Another worker reclaims the job while this one is still working on it.
      job.leaseOwner = 'other-worker:lease';
      return Promise.resolve();
    });
    const job = seed();
    await runner.runDue();
    expect(job).toMatchObject({ status: 'running', leaseOwner: 'other-worker:lease' });
  });
});

describe('a job that fails for good', () => {
  function watchFailures(seen: { code: string; status?: string; documentId: string }[]) {
    const onFailed: OnFailed = (context) => {
      const job = seenJob.current;
      seen.push({
        code: context.code,
        documentId: context.payload.documentId,
        ...(job ? { status: job.status } : {}),
      });
      expect(context.actor.userId).toBe(SYSTEM_ACTOR_ID);
      expect(context.requestId).toBe(`job:${context.job.id}`);
      return Promise.resolve();
    };
    return onFailed;
  }
  const seenJob: { current?: FakeJobRow } = {};

  it('tells the kind, in the transaction that ends the job, with the code it failed with', async () => {
    const seen: { code: string; status?: string; documentId: string }[] = [];
    const { runner, seed } = setUp(
      () => Promise.reject(new JobError('not_found', false)),
      {},
      { onFailed: watchFailures(seen) },
    );
    seenJob.current = seed();
    await runner.runDue();
    expect(seen).toEqual([{ code: 'not_found', status: 'failed', documentId: DOCUMENT }]);
  });

  it('does not tell the kind about an attempt that will be retried', async () => {
    const onFailed = vi.fn(() => Promise.resolve());
    const { runner, seed } = setUp(
      () => Promise.reject(new JobError('check_unfinished', true)),
      {},
      { onFailed },
    );
    const job = seed();
    await runner.runDue();
    expect(job.status).toBe('queued');
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('tells the kind when a worker died on the last attempt', async () => {
    const seen: { code: string; status?: string; documentId: string }[] = [];
    const { runner, seed, handler } = setUp(succeed, {}, { onFailed: watchFailures(seen) });
    seenJob.current = seed({
      status: 'running',
      attempts: 3,
      leaseOwner: 'dead-worker:lease',
      leaseExpiresAt: new Date(START.getTime() - 1),
    });
    await runner.runDue();
    expect(handler).not.toHaveBeenCalled();
    expect(seen).toEqual([{ code: 'lease_expired', status: 'failed', documentId: DOCUMENT }]);
  });

  it('still ends the job and reports it when the kind cannot record the failure', async () => {
    const broken = new Error('synthetic hook failure');
    const { runner, seed, reportError } = setUp(
      () => Promise.reject(new JobError('not_found', false)),
      {},
      { onFailed: () => Promise.reject(broken) },
    );
    const job = seed();
    await runner.runDue();
    expect(job).toMatchObject({ status: 'failed', lastErrorCode: 'not_found' });
    expect(reportError).toHaveBeenCalledWith(broken, CHECK.kind);
  });
});

describe('shutdown', () => {
  it('stops claiming and lets a running job finish', async () => {
    let finish: () => void = () => undefined;
    const { runner, seed, handler } = setUp(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      { pollIntervalMs: 5, concurrency: 1 },
    );
    const job = seed();
    const later = seed({ runAfter: new Date(1) });
    runner.start();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    const stopped = runner.stop();
    finish();
    await stopped;
    expect(job.status).toBe('succeeded');
    expect(later.status).toBe('queued');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('gives back the lease of a job still running when the grace period ends', async () => {
    const { runner, seed, handler } = setUp(() => new Promise<void>(() => undefined), {
      pollIntervalMs: 5,
      shutdownGraceMs: 10,
    });
    const job = seed();
    runner.start();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    await runner.stop();
    expect(job).toMatchObject({ status: 'queued', attempts: 0, leaseOwner: null });
  });

  it('signals the handler to stop when its lease is given back', async () => {
    let signal: AbortSignal | undefined;
    const { runner, seed, handler } = setUp(
      (context) => {
        signal = context.signal;
        return new Promise<void>(() => undefined);
      },
      { pollIntervalMs: 5, shutdownGraceMs: 10 },
    );
    seed();
    runner.start();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    await runner.stop();
    expect(signal?.aborted).toBe(true);
  });
});

const DAILY = defineJob({
  kind: 'synthetic.daily',
  payloadIds: ['organisationId'],
  resourceType: 'organisation',
  resourceKey: 'organisationId',
  maxAttempts: 2,
});
const ONE_DAY_MS = 86_400_000;

function setUpRecurring(
  firstRunAt: (now: Date) => Date = (now) => new Date(now.getTime() + ONE_DAY_MS),
) {
  const fake = createFakeJobDatabase([ORG_A, ORG_B]);
  const clock = new Clock();
  const reportError = vi.fn(() => Promise.resolve());
  const handler = vi.fn(succeed);
  const recurring: RecurringJob = {
    definition: DAILY,
    payloadFor: (orgId) => ({ organisationId: orgId }),
    firstRunAt,
  };
  const runner = createJobRunner(
    {
      db: fake.db,
      jobs: createJobRegistry([handleJob(DAILY, handler)]),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      reportError,
      clock: clock.now,
      recurring: [recurring],
    },
    { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId: 'worker-test', renewEveryMs: 3_600_000 },
  );
  const dailyJobs = (orgId: string) =>
    fake.rows.filter((row) => row.orgId === orgId && row.kind === DAILY.kind);
  return { fake, clock, runner, handler, reportError, dailyJobs };
}

describe('recurring jobs', () => {
  it('queues one run for every organisation, for its organisation, at the first run time', async () => {
    const { runner, dailyJobs } = setUpRecurring();
    await runner.runDue();
    for (const orgId of [ORG_A, ORG_B]) {
      expect(dailyJobs(orgId)).toHaveLength(1);
      expect(dailyJobs(orgId)[0]).toMatchObject({
        status: 'queued',
        payload: { organisationId: orgId },
        resourceId: orgId,
        runAfter: new Date(START.getTime() + ONE_DAY_MS),
        enqueuedByUserId: null,
      });
    }
  });

  it('queues no second run while one is pending, however often it polls', async () => {
    const { runner, clock, dailyJobs } = setUpRecurring();
    await runner.runDue();
    clock.advance(DEFAULT_JOB_RUNNER_OPTIONS.scheduleEveryMs);
    await runner.runDue();
    clock.advance(DEFAULT_JOB_RUNNER_OPTIONS.scheduleEveryMs);
    await runner.runDue();
    expect(dailyJobs(ORG_A)).toHaveLength(1);
  });

  it('runs a run that is due, then queues none until the next check', async () => {
    const { runner, handler, dailyJobs } = setUpRecurring((now) => now);
    expect(await runner.runDue()).toBe(2);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(await runner.runDue()).toBe(0);
    expect(dailyJobs(ORG_A).map((row) => row.status)).toEqual(['succeeded']);
  });

  it('queues a new run at the next check once the last one ended without queuing one', async () => {
    const { runner, clock, dailyJobs } = setUpRecurring();
    await runner.runDue();
    const first = dailyJobs(ORG_A)[0];
    if (first) first.status = 'failed';
    clock.advance(DEFAULT_JOB_RUNNER_OPTIONS.scheduleEveryMs - 1);
    await runner.runDue();
    expect(dailyJobs(ORG_A)).toHaveLength(1);
    clock.advance(1);
    await runner.runDue();
    expect(dailyJobs(ORG_A).map((row) => row.status)).toEqual(['failed', 'queued']);
  });

  it('holds the organisation’s schedule row in every scheduling transaction', async () => {
    const { runner, fake } = setUpRecurring();
    await runner.runDue();
    expect(fake.schedules.get(`${ORG_A}:${DAILY.kind}`)).toBe(1);
    expect(fake.schedules.get(`${ORG_B}:${DAILY.kind}`)).toBe(1);
  });

  it('queues nothing when no recurring job is registered', async () => {
    const { runner, fake } = setUp(succeed);
    await runner.runDue();
    expect(fake.rows).toEqual([]);
  });
});

const EXPORT = defineJob({
  kind: 'synthetic.export',
  payloadIds: ['documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  maxAttempts: 3,
  runsWhileSuspended: true,
});
const SEND = defineJob({
  kind: 'synthetic.send',
  payloadIds: ['documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  maxAttempts: 3,
});

/** ORG_A active, ORG_B suspended; one kind marked to run while suspended, one not. */
function setUpSuspended(recurring: readonly RecurringJob[] = []) {
  const fake = createFakeJobDatabase([ORG_A], [ORG_B]);
  const clock = new Clock();
  const ran: { kind: string; orgId: string }[] = [];
  const record = (kind: string) => () => {
    ran.push({ kind, orgId: requireOrgId('test') });
    return Promise.resolve();
  };
  const runner = createJobRunner(
    {
      db: fake.db,
      jobs: createJobRegistry([
        handleJob(EXPORT, record(EXPORT.kind)),
        handleJob(SEND, record(SEND.kind)),
        handleJob(DAILY, record(DAILY.kind)),
      ]),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      reportError: vi.fn(() => Promise.resolve()),
      clock: clock.now,
      recurring,
    },
    { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId: 'worker-test', renewEveryMs: 3_600_000 },
  );
  const seed = (kind: string, orgId = ORG_B, row: Partial<FakeJobRow> = {}) =>
    fake.seed({ orgId, kind, payload: { documentId: DOCUMENT }, ...row });
  return { fake, clock, runner, ran, seed };
}

describe('suspended organisations', () => {
  it('runs a kind marked to run while suspended', async () => {
    const { runner, ran, seed } = setUpSuspended();
    const job = seed(EXPORT.kind);
    expect(await runner.runDue()).toBe(1);
    expect(ran).toEqual([{ kind: EXPORT.kind, orgId: ORG_B }]);
    expect(job.status).toBe('succeeded');
  });

  it('parks every unmarked kind, even when it is the oldest due job', async () => {
    const { runner, ran, seed } = setUpSuspended();
    const send = seed(SEND.kind, ORG_B, { runAfter: new Date(0) });
    seed(EXPORT.kind, ORG_B, { runAfter: new Date(1) });
    expect(await runner.runDue()).toBe(1);
    expect(ran).toEqual([{ kind: EXPORT.kind, orgId: ORG_B }]);
    expect(send).toMatchObject({ status: 'queued', attempts: 0 });
  });

  it('parks an unmarked kind whose worker died, without failing it', async () => {
    const { runner, seed } = setUpSuspended();
    const send = seed(SEND.kind, ORG_B, {
      status: 'running',
      attempts: 3,
      leaseOwner: 'gone',
      leaseExpiresAt: new Date(START.getTime() - 1),
    });
    expect(await runner.runDue()).toBe(0);
    expect(send).toMatchObject({ status: 'running', lastErrorCode: null });
  });

  it('parks a kind nobody registered, rather than failing it as unknown', async () => {
    const { runner, seed } = setUpSuspended();
    const stray = seed('synthetic.unregistered');
    expect(await runner.runDue()).toBe(0);
    expect(stray.status).toBe('queued');
  });

  it('still runs every kind of an active organisation', async () => {
    const { runner, ran, seed } = setUpSuspended();
    seed(SEND.kind, ORG_A);
    expect(await runner.runDue()).toBe(1);
    expect(ran).toEqual([{ kind: SEND.kind, orgId: ORG_A }]);
  });

  it('runs the parked jobs once the organisation is restored', async () => {
    const { fake, runner, ran, seed } = setUpSuspended();
    const send = seed(SEND.kind);
    expect(await runner.runDue()).toBe(0);
    fake.setStatus(ORG_B, 'active');
    expect(await runner.runDue()).toBe(1);
    expect(ran).toEqual([{ kind: SEND.kind, orgId: ORG_B }]);
    expect(send.status).toBe('succeeded');
  });

  it('parks the unmarked kinds again when an active organisation is suspended', async () => {
    const { fake, runner, seed } = setUpSuspended();
    fake.setStatus(ORG_A, 'suspended');
    const send = seed(SEND.kind, ORG_A);
    expect(await runner.runDue()).toBe(0);
    expect(send.status).toBe('queued');
  });

  it('schedules no recurring job for a suspended organisation', async () => {
    const { fake, runner } = setUpSuspended([
      {
        definition: DAILY,
        payloadFor: (orgId) => ({ organisationId: orgId }),
        firstRunAt: (now) => new Date(now.getTime() + ONE_DAY_MS),
      },
    ]);
    await runner.runDue();
    expect(fake.rows.filter((row) => row.orgId === ORG_B)).toEqual([]);
    expect(fake.rows.filter((row) => row.orgId === ORG_A)).toHaveLength(1);
  });

  it('asks a suspended organisation’s queue only for the marked kinds', async () => {
    const { fake, runner } = setUpSuspended();
    const findFirst = vi.spyOn(fake.tenant.job as { findFirst: () => unknown }, 'findFirst');
    await runner.runDue();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ kind: { in: [EXPORT.kind] } }) as unknown,
      }),
    );
  });
});
