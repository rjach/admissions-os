import { vi } from 'vitest';
import { runWithContext } from '../platform/context';
import type { TenantDb } from '../platform/db/database';
import {
  systemActor,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../platform/jobs';
import type { flexibleFakeDatabase } from './fake-tenant';
import { ORG } from './route-contract';

const JOB = '444444444444444444444444';
/** The user whose request queued the job in these tests. */
export const JOB_USER = 'bbbbbbbbbbbbbbbbbbbbbbbb';

/**
 * A job context over a flexible fake tenant client, and a runner that runs the
 * job inside the tenant context as the job runner would.
 *
 * @param job - The registered job
 * @param fake - The fake database
 * @param options - Payload, attempt and time
 */
export function fakeJobRun<TKey extends string>(
  job: RegisteredJob,
  fake: ReturnType<typeof flexibleFakeDatabase>,
  options: { payload: JobPayload<TKey>; attempt?: number; now: Date },
) {
  const completeIn = vi.fn(() => Promise.resolve());
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const context: JobContext<JobPayload<TKey>> = {
    job: {
      id: JOB,
      kind: job.definition.kind,
      orgId: ORG,
      attempt: options.attempt ?? 1,
      maxAttempts: job.definition.maxAttempts,
    },
    payload: options.payload,
    enqueuedByUserId: JOB_USER,
    actor: systemActor(ORG),
    db: fake.tenant as unknown as TenantDb,
    requestId: `job:${JOB}`,
    now: () => options.now,
    logger,
    signal: new AbortController().signal,
    completeIn,
    holdLeaseIn: vi.fn(() => Promise.resolve()),
  };
  const run = () =>
    runWithContext({ requestId: context.requestId, actor: context.actor }, () =>
      job.run(context as JobContext<JobPayload<string>>),
    );
  return { context, completeIn, logger, run };
}
