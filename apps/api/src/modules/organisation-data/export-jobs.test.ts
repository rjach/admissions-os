import { randomBytes } from 'node:crypto';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { TenantScopeError } from '../../platform/db/tenant-scope';
import { AppError } from '../../platform/errors';
import { deriveFieldKey } from '../../platform/field-encryption';
import { exportKeyFor } from '../../platform/storage/storage';
import { fakeJobRun, JOB_USER } from '../../test/fake-job-context';
import { createFakeStorage } from '../../test/fake-storage';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import { organisationExportExpireJob, organisationExportJob } from './export-jobs';

const REQUEST = '111111111111111111111111';
const NOW = new Date('2026-12-10T10:00:00Z');
const SEVEN_DAYS_LATER = new Date('2026-12-17T10:00:00Z');
const payload = { organisationDataRequestId: REQUEST };
const storageKey = exportKeyFor(ORG, REQUEST);
const FIELD_KEY = deriveFieldKey(randomBytes(32));

function withRequest(overrides: Record<string, unknown> = {}) {
  const fake = flexibleFakeDatabase();
  fake.tenant.organisationDataRequest?.findUnique?.mockResolvedValue({
    id: REQUEST,
    kind: 'export',
    status: 'requested',
    exportStorageKey: null,
    exportExpiresAt: null,
    ...overrides,
  });
  fake.tenant.job?.create?.mockResolvedValue({ id: '555555555555555555555555' });
  return fake;
}

const statusWrites = (fake: ReturnType<typeof flexibleFakeDatabase>) =>
  (fake.tenant.organisationDataRequest?.update?.mock.calls ?? []).map(
    (call: unknown[]) => (call[0] as { data: { status?: string } }).data.status,
  );

describe('organisation.export', () => {
  it('builds the zip, marks the request ready for 7 days, audits it and queues the deletion', async () => {
    const fake = withRequest();
    const storage = createFakeStorage();
    const { run, completeIn } = fakeJobRun(
      organisationExportJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
      fake,
      {
        payload,
        now: NOW,
      },
    );
    await run();
    expect(storage.exports.has(storageKey)).toBe(true);
    expect(statusWrites(fake)).toEqual(['in_progress', 'ready']);
    expect(fake.tenant.organisationDataRequest?.update).toHaveBeenLastCalledWith({
      where: { id: REQUEST },
      data: {
        status: 'ready',
        exportStorageKey: storageKey,
        exportBytes: storage.exports.get(storageKey)?.length,
        exportReadyAt: NOW,
        exportExpiresAt: SEVEN_DAYS_LATER,
      },
      select: { id: true },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.export_ready']);
    expect(fake.tenant.auditEvent?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorKind: 'system',
          onBehalfOfUserId: JOB_USER,
        }) as unknown,
      }),
    );
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'organisation.export_expire',
          payload,
          runAfter: SEVEN_DAYS_LATER,
        }) as unknown,
      }),
    );
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it.each(['ready', 'completed', 'failed'])(
    'changes nothing for a request already %s',
    async (status) => {
      const fake = withRequest({ status });
      const storage = createFakeStorage();
      const { run, completeIn } = fakeJobRun(
        organisationExportJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
        fake,
        {
          payload,
          now: NOW,
        },
      );
      await run();
      expect(storage.exports.size).toBe(0);
      expect(statusWrites(fake)).toEqual([]);
      expect(completeIn).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['missing', null],
    ['a deletion request', { id: REQUEST, kind: 'deletion', status: 'requested' }],
  ])('fails without retry when the request is %s', async (_case, request) => {
    const fake = flexibleFakeDatabase();
    fake.tenant.organisationDataRequest?.findUnique?.mockResolvedValue(request);
    const { run } = fakeJobRun(
      organisationExportJob({ storage: createFakeStorage().storage, fieldKey: FIELD_KEY }),
      fake,
      {
        payload,
        now: NOW,
      },
    );
    await expect(run()).rejects.toMatchObject({ code: 'request_missing', retry: false });
  });

  it('leaves the request in progress for a retry when an early attempt fails', async () => {
    const fake = withRequest();
    const storage = createFakeStorage();
    storage.exportFailure.failNextStore = true;
    const { run } = fakeJobRun(
      organisationExportJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
      fake,
      {
        payload,
        now: NOW,
        attempt: 1,
      },
    );
    await expect(run()).rejects.toThrow();
    expect(statusWrites(fake)).toEqual(['in_progress']);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('leaves the request for the runner to fail when the error will not be retried', async () => {
    const fake = withRequest();
    const storage = createFakeStorage();
    storage.storage.storeExport = () =>
      Promise.reject(new AppError('storage_not_configured', 'File storage is not set up'));
    const { run } = fakeJobRun(
      organisationExportJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
      fake,
      { payload, now: NOW, attempt: 1 },
    );
    await expect(run()).rejects.toMatchObject({ code: 'storage_not_configured' });
    expect(statusWrites(fake)).toEqual(['in_progress']);
  });

  it('writes nothing for a tenant guard error, which is a bug', async () => {
    const fake = withRequest();
    fake.tenant.student?.findMany?.mockRejectedValue(new TenantScopeError('synthetic'));
    const { run } = fakeJobRun(
      organisationExportJob({ storage: createFakeStorage().storage, fieldKey: FIELD_KEY }),
      fake,
      { payload, now: NOW, attempt: 3 },
    );
    await expect(run()).rejects.toBeInstanceOf(TenantScopeError);
    expect(statusWrites(fake)).toEqual(['in_progress']);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('organisation.export failing for good', () => {
  function failWith(fake: ReturnType<typeof flexibleFakeDatabase>, changed: number) {
    fake.tenant.organisationDataRequest?.updateMany?.mockResolvedValue({ count: changed });
    const job = organisationExportJob({
      storage: createFakeStorage().storage,
      fieldKey: FIELD_KEY,
    });
    const { context } = fakeJobRun(job, fake, { payload, now: NOW });
    return () =>
      job.onFailed?.(
        {
          job: context.job,
          payload,
          enqueuedByUserId: JOB_USER,
          actor: context.actor,
          requestId: context.requestId,
          code: 'lease_expired',
        },
        fake.tenant as unknown as Parameters<NonNullable<typeof job.onFailed>>[1],
      );
  }

  it('marks a request still building as failed with the job’s code, and audits it', async () => {
    const fake = withRequest({ status: 'in_progress' });
    await failWith(fake, 1)();
    expect(fake.tenant.organisationDataRequest?.updateMany).toHaveBeenCalledWith({
      where: { id: REQUEST, kind: 'export', status: { in: ['requested', 'in_progress'] } },
      data: { status: 'failed', failureCode: 'lease_expired' },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.export_failed']);
  });

  it('leaves a request that is no longer building as it is, unaudited', async () => {
    const fake = withRequest({ status: 'ready' });
    await failWith(fake, 0)();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('organisation.export_expire', () => {
  const ready = {
    status: 'ready',
    exportStorageKey: storageKey,
    exportExpiresAt: SEVEN_DAYS_LATER,
  };

  it('deletes the file once its 7 days are over, completes the request and audits it', async () => {
    const fake = withRequest(ready);
    const storage = createFakeStorage();
    storage.exports.set(storageKey, Buffer.from('zip'));
    const { run, completeIn } = fakeJobRun(
      organisationExportExpireJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
      fake,
      { payload, now: SEVEN_DAYS_LATER },
    );
    await run();
    expect(storage.exports.has(storageKey)).toBe(false);
    expect(fake.tenant.organisationDataRequest?.update).toHaveBeenCalledWith({
      where: { id: REQUEST },
      data: { status: 'completed', exportDeletedAt: SEVEN_DAYS_LATER },
      select: { id: true },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['organisation.export_deleted']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('waits when the file is not yet due', async () => {
    const fake = withRequest(ready);
    const storage = createFakeStorage();
    storage.exports.set(storageKey, Buffer.from('zip'));
    const { run } = fakeJobRun(
      organisationExportExpireJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
      fake,
      {
        payload,
        now: NOW,
      },
    );
    await expect(run()).rejects.toMatchObject({ code: 'export_not_due', retry: true });
    expect(storage.exports.has(storageKey)).toBe(true);
  });

  it('changes nothing for a request that is not ready', async () => {
    const fake = withRequest({ ...ready, status: 'completed' });
    const { run } = fakeJobRun(
      organisationExportExpireJob({ storage: createFakeStorage().storage, fieldKey: FIELD_KEY }),
      fake,
      { payload, now: SEVEN_DAYS_LATER },
    );
    await run();
    expect(statusWrites(fake)).toEqual([]);
  });

  it('refuses to delete a key of another organisation, and reports it', async () => {
    const fake = withRequest({
      ...ready,
      exportStorageKey: exportKeyFor('bbbbbbbbbbbbbbbbbbbbbbbb', REQUEST),
    });
    const { run } = fakeJobRun(
      organisationExportExpireJob({ storage: createFakeStorage().storage, fieldKey: FIELD_KEY }),
      fake,
      { payload, now: SEVEN_DAYS_LATER },
    );
    await expect(run()).rejects.toMatchObject({ code: 'export_not_removed', report: true });
    expect(statusWrites(fake)).toEqual([]);
  });
});

describe('organisation.export with sealed values', () => {
  it('builds the sealed folder only when the owner included sealed values', async () => {
    for (const includeSealedValues of [true, false, null]) {
      const fake = withRequest({ includeSealedValues });
      const storage = createFakeStorage();
      const { run } = fakeJobRun(
        organisationExportJob({ storage: storage.storage, fieldKey: FIELD_KEY }),
        fake,
        { payload, now: NOW },
      );
      await run();
      const zip = unzipSync(new Uint8Array(storage.exports.get(storageKey) ?? []));
      const sealed = Object.keys(zip).filter((name) => name.startsWith('sealed/'));
      expect(sealed.length > 0).toBe(includeSealedValues === true);
    }
  });
});
