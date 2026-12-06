import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AI_PURPOSES, type AiGatewayDeps } from '../ai';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import { runWithContext } from '../../platform/context';
import type { TenantDb } from '../../platform/db/database';
import { JobError, systemActor, type JobContext, type JobPayload } from '../../platform/jobs';
import { createLogger } from '../../platform/logger';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import {
  createFakeStorage,
  fakeScanner,
  SYNTHETIC_MALWARE_MARKER,
  SYNTHETIC_PDF,
  type FakeStorage,
} from '../../test/fake-storage';
import { ACTOR_USER, ME, ORG, RECORD } from '../../test/route-contract';
import { runUploadCheck, type UploadCheckJobDependencies } from './upload-check.service';

const ITEM = '111111111111111111111111';
const DOCUMENT = '222222222222222222222222';
const PREVIOUS_DOCUMENT = '333333333333333333333333';
const JOB = '444444444444444444444444';
const NOW = new Date('2026-12-06T10:00:00.000Z');
const QUARANTINE_KEY = `org/${ORG}/quarantine/0f0f0f0f-0000-4000-8000-000000000001`;
const RELEASED_KEY = `org/${ORG}/documents/0f0f0f0f-0000-4000-8000-000000000001`;

type Fake = ReturnType<typeof flexibleFakeDatabase>;

function pendingDocument(fake: Fake, document: Record<string, unknown> = {}) {
  fake.tenant.document?.findFirst?.mockResolvedValue({
    id: DOCUMENT,
    purpose: 'checklist',
    status: 'pending_check',
    storageKey: QUARANTINE_KEY,
    sha256: null,
    checklistItemId: ITEM,
    serviceAgreementId: null,
    uploaderKind: 'member',
    uploadedByMemberId: ME,
    uploadedByStudentId: null,
    ...document,
  });
}

function setUp(options: { bytes?: Buffer; item?: Record<string, unknown> } = {}) {
  const fake = flexibleFakeDatabase();
  const store = createFakeStorage();
  store.put(QUARANTINE_KEY, { bytes: options.bytes ?? SYNTHETIC_PDF, pages: 1 });
  pendingDocument(fake);
  fake.tenant.checklistItem?.findFirst?.mockResolvedValue({
    id: ITEM,
    status: 'approved',
    versionCount: 1,
    currentDocumentId: PREVIOUS_DOCUMENT,
    documentType: 'np.passport',
    ...options.item,
  });
  fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({ fileReviewState: null });
  fake.tenant.job?.create?.mockResolvedValue({ id: JOB });
  const completeIn = vi.fn(() => Promise.resolve());
  const holdLeaseIn = vi.fn(() => Promise.resolve());
  const context: JobContext<JobPayload<'studentId' | 'documentId'>> = {
    job: { id: JOB, kind: 'document.check', orgId: ORG, attempt: 1, maxAttempts: 6 },
    payload: { studentId: RECORD, documentId: DOCUMENT },
    enqueuedByUserId: ACTOR_USER,
    actor: systemActor(ORG),
    db: fake.tenant as unknown as TenantDb,
    requestId: `job:${JOB}`,
    now: () => NOW,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    signal: new AbortController().signal,
    completeIn,
    holdLeaseIn,
  };
  return { fake, store, context, completeIn, holdLeaseIn };
}

function depsWith(
  store: FakeStorage,
  scan = fakeScanner,
  ai?: AiGatewayDeps,
): UploadCheckJobDependencies {
  return {
    storage: store.storage,
    scan,
    logger: createLogger({ level: 'silent', pretty: false }),
    ...(ai ? { ai } : {}),
  };
}

function run(
  context: JobContext<JobPayload<'studentId' | 'documentId'>>,
  deps: UploadCheckJobDependencies,
) {
  return runWithContext({ requestId: context.requestId, actor: context.actor }, () =>
    runUploadCheck(context, deps),
  );
}

async function jobError(work: Promise<unknown>): Promise<JobError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof JobError) return error;
    throw error;
  }
  throw new Error('expected a job error');
}

function auditRows(fake: Fake) {
  return (fake.tenant.auditEvent?.create?.mock.calls ?? []).map(
    (call: unknown[]) => (call[0] as { data: Record<string, unknown> }).data,
  );
}

describe('the upload check job', () => {
  it('releases a clean file as the next version and supersedes the old one', async () => {
    const { fake, store, context, completeIn } = setUp();
    await run(context, depsWith(store));
    expect(store.files.has(QUARANTINE_KEY)).toBe(false);
    expect(store.files.has(RELEASED_KEY)).toBe(true);
    expect(fake.tenant.document?.updateMany).toHaveBeenCalledWith({
      where: { id: DOCUMENT, status: 'pending_check', storageKey: QUARANTINE_KEY },
      data: expect.objectContaining({
        storageKey: RELEASED_KEY,
        sha256: createHash('sha256').update(SYNTHETIC_PDF).digest('hex'),
        bytes: SYNTHETIC_PDF.length,
        checkedAt: NOW,
      }) as unknown,
    });
    expect(fake.tenant.checklistItem?.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM, versionCount: 1, status: 'approved' },
      data: expect.objectContaining({
        versionCount: 2,
        status: 'uploaded',
        currentDocumentId: DOCUMENT,
      }) as unknown,
    });
    expect(fake.tenant.document?.updateMany).toHaveBeenCalledWith({
      where: { id: DOCUMENT, status: 'pending_check' },
      data: { status: 'current', version: 2 },
    });
    expect(fake.tenant.document?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: PREVIOUS_DOCUMENT },
        data: { status: 'superseded', supersededByDocumentId: DOCUMENT },
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.check_clean', 'document.release']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('writes its audit events as the system, for the person who uploaded', async () => {
    const { fake, store, context } = setUp();
    await run(context, depsWith(store));
    expect(auditRows(fake)).toEqual([
      expect.objectContaining({
        orgId: ORG,
        actorUserId: SYSTEM_ACTOR_ID,
        actorKind: 'system',
        onBehalfOfUserId: ACTOR_USER,
        requestId: `job:${JOB}`,
      }),
      expect.objectContaining({ actorKind: 'system', onBehalfOfUserId: ACTOR_USER }),
    ]);
  });

  it('checks its lease in every transaction', async () => {
    const { store, context, holdLeaseIn } = setUp();
    await run(context, depsWith(store));
    expect(holdLeaseIn).toHaveBeenCalledTimes(2);
  });

  it('cancels a file approval when an approved document gets a new version', async () => {
    const { fake, store, context } = setUp();
    fake.tenant.fileApproval?.findFirst?.mockResolvedValue({
      id: RECORD,
      approvedByMemberId: ME,
      approvedAt: NOW,
    });
    await run(context, depsWith(store));
    expect(fake.tenant.fileApproval?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          revokeCause: 'document_changed',
          revokedByMemberId: null,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual([
      'document.check_clean',
      'file.revoke',
      'document.release',
    ]);
  });

  it('deletes a file the scanner flags, records only the reason and ends', async () => {
    const { fake, store, context, completeIn } = setUp({
      bytes: Buffer.from(`%PDF-1.7\n${SYNTHETIC_MALWARE_MARKER}`, 'latin1'),
    });
    await run(context, depsWith(store));
    expect(store.files.has(QUARANTINE_KEY)).toBe(false);
    expect(fake.tenant.document?.updateMany).toHaveBeenCalledWith({
      where: { id: DOCUMENT, status: 'pending_check' },
      data: { status: 'rejected', rejectionReason: 'malware', checkedAt: NOW },
    });
    expect(fake.tenant.checklistItem?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual(['document.check_reject']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['clamd is unreachable', 'unreachable'],
    ['the scan timed out', 'timeout'],
  ] as const)('leaves the file in quarantine and retries when %s', async (_case, problem) => {
    const { fake, store, context, completeIn } = setUp();
    const error = await jobError(
      run(
        context,
        depsWith(store, () => Promise.resolve({ verdict: 'failed', problem })),
      ),
    );
    expect([error.code, error.retry]).toEqual(['check_unfinished', true]);
    expect(store.files.has(QUARANTINE_KEY)).toBe(true);
    expect(fake.tenant.document?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
    expect(completeIn).not.toHaveBeenCalled();
  });

  it('fails without retrying when the file left quarantine for documents but was never recorded', async () => {
    const { store, context } = setUp();
    store.files.set(RELEASED_KEY, { bytes: SYNTHETIC_PDF, format: 'pdf', pages: 1, kind: 'image' });
    store.files.delete(QUARANTINE_KEY);
    const error = await jobError(run(context, depsWith(store)));
    expect([error.code, error.retry, error.report]).toEqual(['released_unrecorded', false, true]);
  });

  it('resumes after the clean file was recorded, without scanning again', async () => {
    const { fake, store, context } = setUp();
    pendingDocument(fake, { storageKey: RELEASED_KEY, sha256: 'a'.repeat(64) });
    const scan = vi.fn(fakeScanner);
    await run(context, depsWith(store, scan));
    expect(scan).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual(['document.release']);
  });

  it('does nothing for a document already checked', async () => {
    const { fake, store, context } = setUp();
    pendingDocument(fake, { status: 'current' });
    await run(context, depsWith(store));
    expect(store.files.has(QUARANTINE_KEY)).toBe(true);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('ends without retrying when the document is not the student’s', async () => {
    const { fake, store, context } = setUp();
    fake.tenant.document?.findFirst?.mockResolvedValue(null);
    const error = await jobError(run(context, depsWith(store)));
    expect([error.code, error.retry]).toEqual(['document_not_found', false]);
  });

  it('keeps a clean file, not current, when its item stopped taking files during the scan', async () => {
    const { fake, store, context, completeIn } = setUp({ item: { status: 'not_applicable' } });
    await run(context, depsWith(store));
    expect(fake.tenant.checklistItem?.updateMany).not.toHaveBeenCalled();
    expect(fake.tenant.document?.updateMany).toHaveBeenCalledWith({
      where: { id: DOCUMENT, status: 'pending_check' },
      data: { status: 'superseded' },
    });
    expect(auditActionsOf(fake.tenant)).toEqual([
      'document.check_clean',
      'document.release_unattached',
    ]);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('signs the agreement with a clean signed copy, recording who uploaded it', async () => {
    const { fake, store, context } = setUp();
    pendingDocument(fake, {
      purpose: 'agreement',
      checklistItemId: null,
      serviceAgreementId: RECORD,
    });
    fake.tenant.serviceAgreement?.findFirst?.mockResolvedValue({ id: RECORD, status: 'sent' });
    await run(context, depsWith(store));
    expect(fake.tenant.serviceAgreement?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, status: 'sent' },
      data: expect.objectContaining({
        status: 'signed',
        signedDocumentId: DOCUMENT,
        signatureMethod: 'signed_copy_upload',
        signedRecordedByKind: 'member',
        signedRecordedByMemberId: ME,
      }) as unknown,
    });
    expect(auditActionsOf(fake.tenant)).toEqual([
      'document.check_clean',
      'agreement.sign',
      'document.release',
    ]);
  });
});

describe('reading after release', () => {
  function gateway(overrides: Partial<AiGatewayDeps> = {}): AiGatewayDeps {
    return {
      registry: AI_PURPOSES,
      config: {
        models: {
          fast: {
            id: 'claude-haiku-5-5',
            price: { inputCentsPerMillion: 10, outputCentsPerMillion: 50 },
          },
          strong: {
            id: 'claude-opus-5-5',
            price: { inputCentsPerMillion: 400, outputCentsPerMillion: 2000 },
          },
        },
        disabledPurposes: new Set(),
        monthlyBudgetMinorUnits: 1_000_000,
      },
      provider: { complete: () => Promise.reject(new Error('no model call in this test')) },
      runs: {
        reserve: () => Promise.resolve(true),
        settle: () => Promise.resolve(),
        record: () => Promise.resolve('a'.repeat(24)),
        committedSpend: () => Promise.resolve(0),
      },
      isKillSwitchOn: () => Promise.resolve(false),
      hasAiConsent: () => Promise.resolve(true),
      now: () => NOW,
      ...overrides,
    };
  }

  const queuedKinds = (fake: Fake) =>
    (fake.tenant.job?.create?.mock.calls ?? []).map(
      (call: unknown[]) => (call[0] as { data: { kind: string } }).data.kind,
    );

  it('queues a reading of a released file when AI reading is available', async () => {
    const { fake, store, context } = setUp();
    await run(context, depsWith(store, fakeScanner, gateway()));
    expect(queuedKinds(fake)).toEqual(['document.extract']);
  });

  it.each([
    ['the AI flag is off', { isKillSwitchOn: () => Promise.resolve(true) }],
    ['consent is missing', { hasAiConsent: () => Promise.resolve(false) }],
    ['no provider is set up', { provider: undefined }],
  ])('queues no reading when %s', async (_case, overrides) => {
    const { fake, store, context } = setUp();
    await run(context, depsWith(store, fakeScanner, gateway(overrides)));
    expect(queuedKinds(fake)).toEqual([]);
  });

  it('queues no reading of a type AI does not read', async () => {
    const { fake, store, context } = setUp({ item: { documentType: 'np.bank_statement' } });
    await run(context, depsWith(store, fakeScanner, gateway()));
    expect(queuedKinds(fake)).toEqual([]);
  });
});
