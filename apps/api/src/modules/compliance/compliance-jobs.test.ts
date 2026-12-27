import { describe, expect, it, vi } from 'vitest';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import { runWithContext } from '../../platform/context';
import type { TenantDb } from '../../platform/db/database';
import { JobError, systemActor, type JobContext, type JobPayload } from '../../platform/jobs';
import { createLogger } from '../../platform/logger';
import {
  createFakeStorage,
  fakeScanner,
  SYNTHETIC_MALWARE_MARKER,
  SYNTHETIC_PDF,
} from '../../test/fake-storage';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { BRANCH, ME, ORG } from '../../test/route-contract';
import { runComplianceDocumentCheck } from './compliance-documents.service';
import { nextDailyRunAt, runComplianceDaily } from './compliance-jobs';

const JOB = '444444444444444444444444';
const LICENCE = '131313131313131313131313';
const OTHER_LICENCE = '171717171717171717171717';
const DOCUMENT = '141414141414141414141414';
const NOW = new Date('2026-12-07T00:15:00.000Z');
const QUARANTINE_KEY = `org/${ORG}/quarantine/0f0f0f0f-0000-4000-8000-000000000001`;

type Fake = ReturnType<typeof flexibleFakeDatabase>;

function contextFor<TPayload>(fake: Fake, kind: string, payload: TPayload) {
  const completeIn = vi.fn(() => Promise.resolve());
  const holdLeaseIn = vi.fn(() => Promise.resolve());
  const warn = vi.fn();
  const context: JobContext<TPayload> = {
    job: { id: JOB, kind, orgId: ORG, attempt: 1, maxAttempts: 3 },
    payload,
    enqueuedByUserId: null,
    actor: systemActor(ORG),
    db: fake.tenant as unknown as TenantDb,
    requestId: `job:${JOB}`,
    now: () => NOW,
    logger: { info: vi.fn(), warn, error: vi.fn() },
    signal: new AbortController().signal,
    completeIn,
    holdLeaseIn,
  };
  return { context, completeIn, holdLeaseIn, warn };
}

function asJob<TResult>(context: JobContext<unknown>, work: () => Promise<TResult>) {
  return runWithContext({ requestId: context.requestId, actor: context.actor }, work);
}

describe('nextDailyRunAt', () => {
  it.each([
    ['2026-12-07T00:00:00.000Z', '2026-12-07T00:15:00.000Z'],
    ['2026-12-07T00:15:00.000Z', '2026-12-08T00:15:00.000Z'],
    ['2026-12-07T23:59:59.000Z', '2026-12-08T00:15:00.000Z'],
    ['2026-12-31T12:00:00.000Z', '2027-01-01T00:15:00.000Z'],
  ])('after %s runs at %s', (now, expected) => {
    expect(nextDailyRunAt(new Date(now)).toISOString()).toBe(expected);
  });
});

describe('the daily compliance run', () => {
  function setUp(licences: { id: string; expiresOn: string }[]) {
    const fake = flexibleFakeDatabase();
    fake.tenant.branch?.findMany?.mockResolvedValue([{ id: BRANCH, name: 'Synthetic Office' }]);
    fake.tenant.branchLicence?.findMany?.mockResolvedValue(
      licences.map((licence) => ({ ...licence, branchId: BRANCH })),
    );
    fake.tenant.membership?.findFirst?.mockResolvedValue({ id: ME });
    fake.tenant.task?.create?.mockResolvedValue({ id: 'task' });
    fake.tenant.job?.create?.mockResolvedValue({ id: 'next-job' });
    return { fake, ...contextFor(fake, 'compliance.daily', { organisationId: ORG }) };
  }

  const run = (context: JobContext<JobPayload<'organisationId'>>) =>
    asJob(context as JobContext<unknown>, () => runComplianceDaily(context));

  it('queues notification with the reminder transaction and rolls both back on failure', async () => {
    const success = setUp([{ id: LICENCE, expiresOn: '2027-01-06' }]);
    const notify = vi.fn(() => Promise.resolve());
    await asJob(success.context as JobContext<unknown>, () =>
      runComplianceDaily(success.context, { enqueueReminderInTransaction: notify }),
    );
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ orgId: ORG, assigneeMemberId: ME }),
    );

    const failure = setUp([{ id: LICENCE, expiresOn: '2027-01-06' }]);
    failure.fake.tenant.task?.create?.mockRejectedValueOnce(new Error('synthetic write failure'));
    await expect(
      asJob(failure.context as JobContext<unknown>, () =>
        runComplianceDaily(failure.context, { enqueueReminderInTransaction: notify }),
      ),
    ).rejects.toThrow('synthetic write failure');
    expect(notify).toHaveBeenCalledOnce();
  });

  it('creates an owner task for a licence that reached a threshold, and none for one that has not', async () => {
    const { fake, context } = setUp([
      { id: LICENCE, expiresOn: '2027-01-06' }, // 30 days left
      { id: OTHER_LICENCE, expiresOn: '2027-03-08' }, // 91 days left
    ]);
    await run(context);
    expect(fake.tenant.task?.create).toHaveBeenCalledTimes(1);
    expect(fake.tenant.task?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          assigneeMemberId: ME,
          createdByMemberId: SYSTEM_ACTOR_ID,
          branchId: BRANCH,
          dueAt: new Date('2027-01-06T00:00:00.000Z'),
        }) as unknown,
      }),
    );
    expect(fake.tenant.licenceReminder?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          licenceId: LICENCE,
          threshold: 'days_30',
          expiresOn: '2027-01-06',
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['licence.renewal_reminder']);
  });

  it('creates nothing again for a reminder already recorded: a rerun is safe', async () => {
    const { fake, context, completeIn } = setUp([{ id: LICENCE, expiresOn: '2027-01-06' }]);
    fake.tenant.licenceReminder?.findMany?.mockResolvedValue([
      { licenceId: LICENCE, threshold: 'days_30', expiresOn: '2027-01-06' },
    ]);
    await run(context);
    expect(fake.tenant.task?.create).not.toHaveBeenCalled();
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('reminds afresh for a renewed licence with a new expiry date', async () => {
    const { fake, context } = setUp([{ id: LICENCE, expiresOn: '2026-12-07' }]);
    fake.tenant.licenceReminder?.findMany?.mockResolvedValue([
      { licenceId: LICENCE, threshold: 'on_expiry', expiresOn: '2025-12-07' },
    ]);
    await run(context);
    expect(fake.tenant.licenceReminder?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          threshold: 'on_expiry',
          expiresOn: '2026-12-07',
        }) as unknown,
      }),
    );
  });

  it('ends itself before queuing tomorrow’s run, at 00:15 UTC', async () => {
    const { fake, context, completeIn } = setUp([]);
    const order: string[] = [];
    completeIn.mockImplementation(() => {
      order.push('complete');
      return Promise.resolve();
    });
    fake.tenant.job?.findFirst?.mockImplementation(() => {
      order.push('find-pending');
      return Promise.resolve(null);
    });
    await run(context);
    expect(order).toEqual(['complete', 'find-pending']);
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'compliance.daily',
          resourceType: 'organisation',
          resourceId: ORG,
          runAfter: new Date('2026-12-08T00:15:00.000Z'),
        }) as unknown,
      }),
    );
  });

  it('queues no second run when one is already pending', async () => {
    const { fake, context } = setUp([]);
    fake.tenant.job?.findFirst?.mockResolvedValue({ id: 'pending' });
    await run(context);
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('logs and creates nothing when the organisation has no active owner', async () => {
    const { fake, context, warn } = setUp([{ id: LICENCE, expiresOn: '2027-01-06' }]);
    fake.tenant.membership?.findFirst?.mockResolvedValue(null);
    await run(context);
    expect(fake.tenant.task?.create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'no_active_owner' }),
      'licence reminders skipped',
    );
  });
});

describe('the compliance file check', () => {
  function setUp(bytes: Buffer | null) {
    const fake = flexibleFakeDatabase();
    const store = createFakeStorage();
    if (bytes) store.put(QUARANTINE_KEY, { bytes, pages: 1 });
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      status: 'pending_check',
      storageKey: QUARANTINE_KEY,
    });
    const deps = {
      storage: store.storage,
      scan: fakeScanner,
      logger: createLogger({ level: 'silent', pretty: false }),
    };
    return {
      fake,
      deps,
      ...contextFor(fake, 'compliance.document_check', { documentId: DOCUMENT }),
    };
  }

  const run = (
    context: JobContext<JobPayload<'documentId'>>,
    deps: Parameters<typeof runComplianceDocumentCheck>[1],
  ) => asJob(context as JobContext<unknown>, () => runComplianceDocumentCheck(context, deps));

  it('releases a clean file as current, records document.release and ends the job', async () => {
    const { fake, deps, context, completeIn } = setUp(SYNTHETIC_PDF);
    await run(context, deps);
    expect(fake.tenant.document?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DOCUMENT, status: 'pending_check', storageKey: QUARANTINE_KEY },
        data: expect.objectContaining({
          status: 'current',
          storageKey: expect.stringMatching(new RegExp(`^org/${ORG}/documents/`)) as unknown,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.release']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('rejects an infected file with its reason and keeps it out of documents', async () => {
    const { fake, deps, context } = setUp(
      Buffer.concat([SYNTHETIC_PDF, Buffer.from(SYNTHETIC_MALWARE_MARKER)]),
    );
    await run(context, deps);
    expect(fake.tenant.document?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'rejected',
          rejectionReason: 'malware',
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.check_reject']);
  });

  it('fails as unfinished, to be retried, when the file cannot be read', async () => {
    const { deps, context, completeIn } = setUp(null);
    const error = await run(context, deps).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(JobError);
    expect(error).toMatchObject({ code: 'check_unfinished', retry: true });
    expect(completeIn).not.toHaveBeenCalled();
  });

  it('fails without retry for a document that is not a compliance file', async () => {
    const { fake, deps, context } = setUp(SYNTHETIC_PDF);
    fake.tenant.document?.findFirst?.mockResolvedValue(null);
    const error = await run(context, deps).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'document_not_found', retry: false });
    expect(fake.tenant.document?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: DOCUMENT,
          purpose: { in: ['licence', 'deposit', 'premises', 'staff_qualification'] },
        },
      }),
    );
  });

  it('does nothing for a file already checked', async () => {
    const { fake, deps, context, completeIn } = setUp(SYNTHETIC_PDF);
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      status: 'current',
      storageKey: QUARANTINE_KEY,
    });
    await run(context, deps);
    expect(fake.tenant.document?.updateMany).not.toHaveBeenCalled();
    expect(completeIn).not.toHaveBeenCalled();
  });
});
