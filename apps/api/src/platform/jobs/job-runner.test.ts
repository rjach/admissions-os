import { describe, expect, it, vi } from 'vitest';
import { createFakeJobDatabase, objectId, type FakeJobRow } from '../../test/fake-job-database';
import { SYSTEM_ACTOR_ID } from '../audit/audit';
import { currentContext, requireOrgId } from '../context';
import { TenantScopeError } from '../db/tenant-scope';
import {
  createJobRegistry,
  defineJob,
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
} from './job-definition';
import { createJobRunner, DEFAULT_JOB_RUNNER_OPTIONS, type JobRunnerOptions } from './job-runner';
import { RETRY_BASE_MS } from './retry-policy';

const ORG_A = objectId();
const ORG_B = objectId();
const DOCUMENT = objectId();
const START = new Date('2026-12-06T10:00:00.000Z');

const CHECK = defineJob({
  kind: 'synthetic.check',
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

function setUp(run: Run, options: Partial<JobRunnerOptions> = {}) {
  const fake = createFakeJobDatabase([ORG_A, ORG_B]);
  const clock = new Clock();
  const reportError = vi.fn(() => Promise.resolve());
  const handler = vi.fn(run);
  const runner = createJobRunner(
    {
      db: fake.db,
      jobs: createJobRegistry([handleJob(CHECK, handler)]),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      reportError,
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
