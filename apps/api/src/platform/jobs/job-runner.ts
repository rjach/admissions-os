import { randomUUID } from 'node:crypto';
import { runWithContext, type Actor } from '../context';
import type { Database } from '../db/database';
import { productJobEventFor, type CaptureProductEvent } from '../product-analytics';
import {
  LeaseLostError,
  parseJobPayload,
  RUNNER_ERROR_CODES,
  type JobLogger,
  type RegisteredJob,
} from './job-definition';
import { jobOutcomeOf } from './job-outcome';
import { ensureJobQueued, type RecurringJob } from './job-queue';
import {
  createJobStore,
  isScheduleRace,
  type AlsoOnFailure,
  type DueJob,
  type JobStore,
} from './job-store';
import { retryDelayMs } from './retry-policy';
import { systemActor } from './system-actor';

/**
 * The background job runner. One loop per process claims due jobs, one
 * organisation at a time, and runs each inside that organisation's context
 * with the system actor, so the tenant client stays scoped exactly as in a
 * request.
 *
 * Finding work: the tenant client cannot read across organisations, and no
 * reviewed client may. So the runner lists organisations through the
 * directory client (ID and status only) and asks each one's queue in turn,
 * starting after the organisation it served last, which also keeps one busy
 * organisation from starving the rest. That is one query per organisation
 * per idle poll: fine for Release 1, and the reason to replace it with a
 * reviewed cross-tenant claim in platform/db once there are many tenants.
 *
 * Suspended organisations: their queue is asked only for kinds marked
 * `runsWhileSuspended` (the export and paying), on the same `orgId, status,
 * runAfter` index; every other kind stays queued until a restore. Fail
 * closed: an unmarked or unregistered kind is never claimed while suspended.
 * No recurring job is scheduled for a suspended organisation. When no kind is
 * marked, suspended organisations cost no query beyond the listing.
 */

export interface JobRunnerOptions {
  /** Names this process in lease owners and logs. */
  workerId: string;
  /** Jobs run at once in this process. */
  concurrency: number;
  /** Wait between polls when nothing is due. */
  pollIntervalMs: number;
  /** How long a claim holds a job without renewal. */
  leaseMs: number;
  /** How often a running job's lease is renewed. Well under `leaseMs`. */
  renewEveryMs: number;
  /** How long `stop` waits for running jobs before giving their leases back. */
  shutdownGraceMs: number;
  /**
   * How often, per organisation, the runner checks that each recurring job has
   * a run pending. A new organisation gets its first run within this time.
   */
  scheduleEveryMs: number;
}

export const DEFAULT_JOB_RUNNER_OPTIONS: Omit<JobRunnerOptions, 'workerId'> = {
  concurrency: 2,
  pollIntervalMs: 2_000,
  // The upload scan may take 60 seconds and a model call longer, so the lease is
  // renewed while the job runs rather than sized for the slowest job.
  leaseMs: 60_000,
  renewEveryMs: 20_000,
  shutdownGraceMs: 25_000,
  scheduleEveryMs: 60 * 60_000,
};

export interface JobRunnerDependencies {
  db: Pick<Database, 'tenant' | 'directory'>;
  jobs: ReadonlyMap<string, RegisteredJob>;
  logger: JobLogger;
  /** Records an error nobody expected, scrubbed (platform/error-report.ts). */
  reportError: (error: unknown, kind: string) => Promise<void>;
  captureProductEvent?: CaptureProductEvent;
  clock: () => Date;
  /**
   * Limits polling to these organisations; their status is still read through
   * the directory client. Default: every organisation. Tests pass their own,
   * because the test database is shared and never reset.
   */
  organisationIds?: () => Promise<readonly string[]>;
  /**
   * Jobs every active organisation always has one run of, such as a daily
   * check. The runner queues one for an organisation that has none pending,
   * so existing and new organisations need no manual step; each run queues
   * the next itself.
   */
  recurring?: readonly RecurringJob[];
}

export interface JobRunner {
  /** Starts the polling loop. */
  start(): void;
  /** Stops claiming, waits for running jobs up to the grace period, then gives back their leases. */
  stop(): Promise<void>;
  /**
   * Claims and runs due jobs one after another until none is due. For tests
   * and scripts; the loop does the same in the background.
   *
   * @returns How many jobs were run
   */
  runDue(): Promise<number>;
}

const ORGANISATION_PAGE = 100;
/** Every organisation status the runner polls; suspended ones for marked kinds only. */
const POLLED_STATUSES = ['active', 'suspended'] as const;

interface PolledOrganisation {
  id: string;
  suspended: boolean;
}
const POLL_REQUEST_ID = 'jobs:poll';
const SCHEDULE_REQUEST_ID = 'jobs:schedule';
/** Claim tries per organisation per poll, when another worker keeps winning. */
const CLAIM_TRIES = 3;

interface Claimed {
  job: DueJob;
  orgId: string;
  owner: string;
}

/**
 * Creates the runner. Nothing runs until `start` or `runDue`.
 *
 * @param deps - Database, registered jobs, logger, error reporter and clock
 * @param options - Worker name, concurrency and timings
 */
export function createJobRunner(deps: JobRunnerDependencies, options: JobRunnerOptions): JobRunner {
  const { db, jobs, logger, clock } = deps;
  const running = new Set<Promise<void>>();
  const inFlight = new Map<string, { claimed: Claimed; abort: AbortController }>();
  let stopping = false;
  let loop: Promise<void> | undefined;
  let wake: (() => void) | undefined;
  let lastServedOrgId = '';

  const asSystem = <TResult>(orgId: string, requestId: string, work: () => Promise<TResult>) =>
    runWithContext({ requestId, actor: systemActor(orgId) }, work);

  /** Organisations to poll with their status, in ID order, optionally limited to `scope`. */
  async function pollableOrganisations(
    scope: readonly string[] | undefined,
  ): Promise<readonly PolledOrganisation[]> {
    const organisations: PolledOrganisation[] = [];
    let cursor: string | undefined;
    for (;;) {
      const id = { ...(scope ? { in: [...scope] } : {}), ...(cursor ? { gt: cursor } : {}) };
      const page = await db.directory.organisation.findMany({
        where: {
          status: { in: [...POLLED_STATUSES] },
          ...(scope || cursor ? { id } : {}),
        },
        orderBy: { id: 'asc' },
        take: ORGANISATION_PAGE,
        select: { id: true, status: true },
      });
      organisations.push(
        ...page.map((organisation) => ({
          id: organisation.id,
          suspended: organisation.status === 'suspended',
        })),
      );
      if (page.length < ORGANISATION_PAGE) return organisations;
      cursor = page.at(-1)?.id;
    }
  }

  /** Organisations in order, starting after the one served last. */
  function rotated(organisations: readonly PolledOrganisation[]): PolledOrganisation[] {
    const start = organisations.findIndex((organisation) => organisation.id > lastServedOrgId);
    return start <= 0
      ? [...organisations]
      : [...organisations.slice(start), ...organisations.slice(0, start)];
  }

  /**
   * The kind's `onFailed` hook for one job, bound to its payload, or nothing
   * when the kind has none or the payload does not parse.
   */
  function failureHookFor(
    job: Pick<DueJob, 'id' | 'kind' | 'payload' | 'enqueuedByUserId'>,
    orgId: string,
    code: string,
  ): AlsoOnFailure | undefined {
    const registered = jobs.get(job.kind);
    if (!registered?.onFailed) return undefined;
    const payload = parseJobPayload(registered.definition, job.payload);
    if (!payload) return undefined;
    const context = {
      job: { id: job.id, kind: job.kind, orgId },
      payload,
      enqueuedByUserId: job.enqueuedByUserId,
      actor: systemActor(orgId),
      requestId: `job:${job.id}`,
      code,
    };
    return (transaction) => registered.onFailed?.(context, transaction) ?? Promise.resolve();
  }

  /**
   * Fails a job together with its kind's record of the failure. If that record
   * cannot be written, the job still ends, and the error is reported so a
   * person can put the record right.
   */
  async function failWithHook(
    kind: string,
    hook: AlsoOnFailure | undefined,
    fail: (alsoIn?: AlsoOnFailure) => Promise<boolean>,
  ): Promise<boolean> {
    if (!hook) return fail();
    try {
      return await fail(hook);
    } catch (error) {
      await deps.reportError(error, kind);
      return fail();
    }
  }

  async function claimIn(
    orgId: string,
    store: JobStore,
    kinds: readonly string[] | undefined,
  ): Promise<Claimed | undefined> {
    for (let attempt = 0; attempt < CLAIM_TRIES; attempt += 1) {
      const now = clock();
      const due = await store.findDue(now, kinds);
      if (!due) return undefined;
      if (due.status === 'running' && due.attempts >= due.maxAttempts) {
        // Its worker died on the last attempt. Ending it is the claim's whole job.
        const code = RUNNER_ERROR_CODES.leaseExpired;
        const hook = failureHookFor(due, orgId, code);
        const ended = await failWithHook(due.kind, hook, (alsoIn) =>
          store.failAbandoned(due, now, code, alsoIn),
        );
        if (ended) {
          logger.warn(
            { jobId: due.id, kind: due.kind, orgId, code: RUNNER_ERROR_CODES.leaseExpired },
            'job failed',
          );
        }
        continue;
      }
      const owner = `${options.workerId}:${randomUUID()}`;
      if (await store.claim(due, owner, now, options.leaseMs)) {
        return { job: { ...due, attempts: due.attempts + 1 }, orgId, owner };
      }
    }
    return undefined;
  }

  const listOrganisations = async () =>
    pollableOrganisations(deps.organisationIds ? await deps.organisationIds() : undefined);
  /** The kinds a suspended organisation's queue is asked for. Fixed for the runner's life. */
  const kindsWhileSuspended = [...jobs.values()]
    .filter((job) => job.definition.runsWhileSuspended === true)
    .map((job) => job.definition.kind);
  const recurring = deps.recurring ?? [];
  /** When each organisation's recurring jobs were last checked, by this process. */
  const scheduledAt = new Map<string, number>();

  /**
   * Makes sure each recurring job has a run pending in one organisation, at
   * most once per `scheduleEveryMs`. A failure is reported and retried at the
   * next poll; it never stops the organisation's other jobs from running.
   */
  async function scheduleRecurring(orgId: string): Promise<void> {
    if (recurring.length === 0) return;
    const now = clock();
    const last = scheduledAt.get(orgId);
    if (last !== undefined && now.getTime() - last < options.scheduleEveryMs) return;
    const origin = { orgId, userId: null, requestId: SCHEDULE_REQUEST_ID };
    for (const job of recurring) {
      try {
        await asSystem(orgId, SCHEDULE_REQUEST_ID, () =>
          db.tenant.$transaction((transaction) =>
            ensureJobQueued(
              transaction,
              origin,
              job.definition,
              job.payloadFor(orgId),
              job.firstRunAt(now),
            ),
          ),
        );
      } catch (error) {
        // Another worker scheduled it at the same moment: one run is pending either way.
        if (isScheduleRace(error)) continue;
        await deps.reportError(error, job.definition.kind);
        return;
      }
    }
    scheduledAt.set(orgId, now.getTime());
  }

  async function claimNext(): Promise<Claimed | undefined> {
    for (const { id: orgId, suspended } of rotated(await listOrganisations())) {
      if (stopping) return undefined;
      if (suspended && kindsWhileSuspended.length === 0) continue;
      if (!suspended) await scheduleRecurring(orgId);
      const kinds = suspended ? kindsWhileSuspended : undefined;
      const claimed = await asSystem(orgId, POLL_REQUEST_ID, () =>
        claimIn(orgId, createJobStore(db.tenant), kinds),
      );
      if (claimed) {
        lastServedOrgId = orgId;
        return claimed;
      }
    }
    return undefined;
  }

  async function settleFailure(claimed: Claimed, store: JobStore, error: unknown): Promise<void> {
    const { job, orgId, owner } = claimed;
    const fields = { jobId: job.id, kind: job.kind, orgId, attempt: job.attempts };
    if (error instanceof LeaseLostError) {
      // Another worker holds the job; its writes here rolled back. Nothing to record.
      logger.warn({ ...fields, code: 'lease_lost' }, 'job lease lost');
      return;
    }
    const outcome = jobOutcomeOf(error);
    if (outcome.unexpected) await deps.reportError(error, job.kind);
    const now = clock();
    const retry = outcome.retry && job.attempts < job.maxAttempts;
    const recorded = retry
      ? await store.retryLater(
          job.id,
          owner,
          new Date(now.getTime() + retryDelayMs(job.attempts)),
          outcome.code,
        )
      : await failWithHook(job.kind, failureHookFor(job, orgId, outcome.code), (alsoIn) =>
          store.fail(job.id, owner, now, outcome.code, alsoIn),
        );
    const level = !retry && outcome.unexpected ? 'error' : 'warn';
    logger[level](
      { ...fields, code: outcome.code, retry, recorded },
      retry ? 'job will retry' : 'job failed',
    );
  }

  async function execute(claimed: Claimed): Promise<void> {
    const { job, orgId, owner } = claimed;
    const store = createJobStore(db.tenant);
    const fields = { jobId: job.id, kind: job.kind, orgId, attempt: job.attempts };
    const abort = new AbortController();
    inFlight.set(job.id, { claimed, abort });
    const startedAt = clock().getTime();
    const actor: Actor = systemActor(orgId);
    const requestId = `job:${job.id}`;

    const renewal = setInterval(() => {
      void asSystem(orgId, requestId, () =>
        store.renew(job.id, owner, clock(), options.leaseMs),
      ).then(
        (held) => {
          if (!held) abort.abort();
        },
        () => {
          // A failed renewal is not a lost lease; the next one may succeed.
          logger.warn({ ...fields, code: 'renew_failed' }, 'job lease not renewed');
        },
      );
    }, options.renewEveryMs);

    try {
      await asSystem(orgId, requestId, async () => {
        const registered = jobs.get(job.kind);
        if (!registered) {
          // Fail closed: a kind nobody registered is never guessed at.
          await store.fail(job.id, owner, clock(), RUNNER_ERROR_CODES.unknownKind);
          logger.warn({ ...fields, code: RUNNER_ERROR_CODES.unknownKind }, 'job failed');
          return;
        }
        const payload = parseJobPayload(registered.definition, job.payload);
        if (!payload) {
          await store.fail(job.id, owner, clock(), RUNNER_ERROR_CODES.payloadInvalid);
          logger.warn({ ...fields, code: RUNNER_ERROR_CODES.payloadInvalid }, 'job failed');
          return;
        }
        // A holder, not a let: the handler sets it through completeIn, which TypeScript cannot follow.
        const completion = { done: false };
        try {
          await registered.run({
            job: {
              id: job.id,
              kind: job.kind,
              orgId,
              attempt: job.attempts,
              maxAttempts: job.maxAttempts,
            },
            payload,
            enqueuedByUserId: job.enqueuedByUserId,
            actor,
            db: db.tenant,
            requestId,
            now: clock,
            logger,
            signal: abort.signal,
            completeIn: async (transaction) => {
              await store.completeIn(transaction, job.id, owner, clock());
              completion.done = true;
            },
            holdLeaseIn: (transaction) =>
              store.holdIn(transaction, job.id, owner, clock(), options.leaseMs),
          });
          if (!completion.done && !(await store.complete(job.id, owner, clock()))) {
            throw new LeaseLostError(job.id);
          }
          const productEvent = productJobEventFor(job.kind, orgId, job.id);
          if (productEvent && deps.captureProductEvent) {
            try {
              deps.captureProductEvent(productEvent);
            } catch {
              // Telemetry cannot turn a committed job into a failed retry.
            }
          }
          logger.info({ ...fields, durationMs: clock().getTime() - startedAt }, 'job succeeded');
        } catch (error) {
          await settleFailure(claimed, store, error);
        }
      });
    } catch (error) {
      // Recording the outcome failed (the database is unreachable). The lease runs
      // out and another claim retries the job; report it so a person knows.
      await deps.reportError(error, job.kind);
    } finally {
      clearInterval(renewal);
      inFlight.delete(job.id);
    }
  }

  function track(claimed: Claimed): void {
    const work = execute(claimed).finally(() => running.delete(work));
    running.add(work);
  }

  function pause(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, milliseconds);
      function done() {
        clearTimeout(timer);
        wake = undefined;
        resolve();
      }
      wake = done;
    });
  }

  async function poll(): Promise<void> {
    while (!stopping) {
      if (running.size >= options.concurrency) {
        await Promise.race([...running]);
        continue;
      }
      let claimed: Claimed | undefined;
      try {
        claimed = await claimNext();
      } catch (error) {
        await deps.reportError(error, 'poll');
      }
      if (claimed) track(claimed);
      else await pause(options.pollIntervalMs);
    }
  }

  async function giveBack(): Promise<void> {
    for (const { claimed, abort } of inFlight.values()) {
      abort.abort();
      const { job, orgId, owner } = claimed;
      const released = await asSystem(orgId, `job:${job.id}`, () =>
        createJobStore(db.tenant).release(job.id, owner),
      ).catch(() => false);
      logger.warn({ jobId: job.id, kind: job.kind, orgId, released }, 'job given back at shutdown');
    }
  }

  return {
    start() {
      if (loop) return;
      stopping = false;
      loop = poll();
      logger.info(
        { workerId: options.workerId, concurrency: options.concurrency },
        'job runner started',
      );
    },

    async stop() {
      stopping = true;
      wake?.();
      await loop;
      loop = undefined;
      let timer: NodeJS.Timeout | undefined;
      const grace = new Promise<'grace_over'>((resolve) => {
        timer = setTimeout(() => resolve('grace_over'), options.shutdownGraceMs);
      });
      const finished = await Promise.race([
        Promise.all([...running]).then(() => 'done' as const),
        grace,
      ]);
      clearTimeout(timer);
      if (finished === 'grace_over') await giveBack();
      logger.info({ workerId: options.workerId, finished }, 'job runner stopped');
    },

    async runDue() {
      let count = 0;
      for (;;) {
        const claimed = await claimNext();
        if (!claimed) return count;
        await execute(claimed);
        count += 1;
      }
    },
  };
}
