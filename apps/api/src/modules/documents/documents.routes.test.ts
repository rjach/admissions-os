import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import type { PackLibrary } from '@aos/shared/packs';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveFieldKey } from '../../platform/field-encryption';
import { createLogger } from '../../platform/logger';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { MAX_DOWNLOAD_LINK_SECONDS } from '../../platform/storage/storage';
import { auditActionsOf } from '../../test/fake-tenant';
import { createFakeStorage, fakeScanner, type FakeStorage } from '../../test/fake-storage';
import {
  ACTOR_USER,
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { documentRoutes } from './documents.routes';

const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const ITEM = '111111111111111111111111';
const DOCUMENT = '222222222222222222222222';
const NOW = new Date('2026-12-06T10:00:00.000Z');

let packs: PackLibrary;
beforeAll(async () => {
  packs = await loadPackLibrary(PACKS_DIRECTORY);
});

function routesWith(store: FakeStorage = createFakeStorage(), scan = fakeScanner) {
  return documentRoutes({
    storage: store.storage,
    scan,
    logger: createLogger({ level: 'silent', pretty: false }),
    packs,
    fieldKey: deriveFieldKey(randomBytes(32)),
    clock: () => NOW,
  });
}

describeRouteContracts(
  documentRoutes({
    storage: createFakeStorage().storage,
    scan: fakeScanner,
    logger: createLogger({ level: 'silent', pretty: false }),
    packs: { countries: new Map(), corridors: new Map() },
    fieldKey: deriveFieldKey(randomBytes(32)),
    clock: () => NOW,
  }),
  [
    {
      name: 'GET /students/:studentId/checklist',
      method: 'GET',
      url: `/students/${RECORD}/checklist`,
      action: 'document.read',
      invalid: { url: '/students/SYNTHETIC-ID/checklist', echo: 'SYNTHETIC-ID' },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/checklist',
      method: 'POST',
      url: `/students/${RECORD}/checklist`,
      action: 'checklist.generate',
      body: { facts: { 'funding.route': 'loan' } },
      invalid: { body: { facts: { 'funding.route': 'SYNTHETIC-ROUTE' } }, echo: 'SYNTHETIC-ROUTE' },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/checklist/reveal-facts',
      method: 'POST',
      url: `/students/${RECORD}/checklist/reveal-facts`,
      action: 'checklist.reveal_facts',
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/checklist/items',
      method: 'POST',
      url: `/students/${RECORD}/checklist/items`,
      action: 'checklist.manage',
      body: { documentType: 'np.name_verification' },
      invalid: { body: { documentType: 'SYNTHETIC-TYPE' }, echo: 'SYNTHETIC-TYPE' },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/checklist/items/:itemId/not-applicable',
      method: 'POST',
      url: `/students/${RECORD}/checklist/items/${ITEM}/not-applicable`,
      action: 'checklist.manage',
      body: { reason: 'The student has no study gap' },
      invalid: { body: { reason: 'Synthetic reason', orgId: ORG }, echo: ORG },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/checklist/items/:itemId/reopen',
      method: 'POST',
      url: `/students/${RECORD}/checklist/items/${ITEM}/reopen`,
      action: 'checklist.manage',
      readsRecord: true,
    },
    {
      name: 'GET /students/:studentId/checklist/items/:itemId/documents',
      method: 'GET',
      url: `/students/${RECORD}/checklist/items/${ITEM}/documents`,
      action: 'document.read',
      invalid: {
        url: `/students/${RECORD}/checklist/items/${ITEM}/documents?limit=SYNTHETIC-LIMIT`,
        echo: 'SYNTHETIC-LIMIT',
      },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/checklist/items/:itemId/upload-ticket',
      method: 'POST',
      url: `/students/${RECORD}/checklist/items/${ITEM}/upload-ticket`,
      action: 'document.upload',
      invalid: {
        url: `/students/${RECORD}/checklist/items/SYNTHETIC-ITEM/upload-ticket`,
        echo: 'SYNTHETIC-ITEM',
      },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/documents/:documentId/complete',
      method: 'POST',
      url: `/students/${RECORD}/documents/${DOCUMENT}/complete`,
      action: 'document.upload',
      invalid: {
        url: `/students/${RECORD}/documents/SYNTHETIC-DOC/complete`,
        echo: 'SYNTHETIC-DOC',
      },
      readsRecord: true,
    },
    {
      name: 'GET /students/:studentId/documents/:documentId/check',
      method: 'GET',
      url: `/students/${RECORD}/documents/${DOCUMENT}/check`,
      action: 'document.upload',
      invalid: {
        url: `/students/${RECORD}/documents/SYNTHETIC-DOC/check`,
        echo: 'SYNTHETIC-DOC',
      },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/documents/:documentId/download-link',
      method: 'POST',
      url: `/students/${RECORD}/documents/${DOCUMENT}/download-link`,
      action: 'document.download',
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/documents/:documentId/start-review',
      method: 'POST',
      url: `/students/${RECORD}/documents/${DOCUMENT}/start-review`,
      action: 'document.review',
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/documents/:documentId/approve',
      method: 'POST',
      url: `/students/${RECORD}/documents/${DOCUMENT}/approve`,
      action: 'document.review',
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/documents/:documentId/return',
      method: 'POST',
      url: `/students/${RECORD}/documents/${DOCUMENT}/return`,
      action: 'document.review',
      body: { reason: 'Page 2 is missing' },
      invalid: { body: { reason: 'SYNTHETIC-REASON'.repeat(80) }, echo: 'SYNTHETIC-REASON' },
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/file-approval',
      method: 'POST',
      url: `/students/${RECORD}/file-approval`,
      action: 'file.approve',
      readsRecord: true,
    },
    {
      name: 'POST /students/:studentId/file-approval/revoke',
      method: 'POST',
      url: `/students/${RECORD}/file-approval/revoke`,
      action: 'file.approve',
      body: { reason: 'A newer bank statement is coming' },
      invalid: { body: { reason: 'ok', note: 'SYNTHETIC-NOTE' }, echo: 'SYNTHETIC-NOTE' },
      readsRecord: true,
    },
    {
      name: 'GET /review/files',
      method: 'GET',
      url: '/review/files',
      action: 'review.read',
      invalid: { url: '/review/files?state=SYNTHETIC-STATE', echo: 'SYNTHETIC-STATE' },
    },
  ],
);

/** A fake with a visible student whose file is in no state yet. */
function withFile(fake: Fake = fakeWithMember()): Fake {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    destinationCountry: 'AU',
  });
  fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({ fileReviewState: null });
  return fake;
}

function post(routes: ReturnType<typeof routesWith>, fake: Fake, url: string, body?: unknown) {
  return call(routes, fake, actorAs('documentation_officer'), {
    method: 'POST',
    url,
    body,
  });
}

describe('POST .../upload-ticket', () => {
  it('issues a ticket into the organisation quarantine and records a pending document', async () => {
    const fake = withFile();
    fake.tenant.checklistItem?.findFirst?.mockResolvedValue({
      id: ITEM,
      status: 'missing',
      currentDocumentId: null,
      inCurrentChecklist: true,
    });
    fake.tenant.document?.create?.mockResolvedValue({ id: DOCUMENT });
    const response = await post(
      routesWith(),
      fake,
      `/students/${RECORD}/checklist/items/${ITEM}/upload-ticket`,
    );
    const body = response.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(['documentId', 'fields', 'uploadUrl']);
    expect(body.documentId).toBe(DOCUMENT);
    expect(fake.tenant.document?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          purpose: 'checklist',
          checklistItemId: ITEM,
          uploaderKind: 'member',
          uploadedByMemberId: ME,
          storageKey: expect.stringMatching(
            new RegExp(`^org/${ORG}/quarantine/[0-9a-f-]{36}$`),
          ) as unknown,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.upload_start']);
  });

  it('refuses an item marked not applicable', async () => {
    const fake = withFile();
    fake.tenant.checklistItem?.findFirst?.mockResolvedValue({
      id: ITEM,
      status: 'not_applicable',
      currentDocumentId: null,
      inCurrentChecklist: true,
    });
    const response = await post(
      routesWith(),
      fake,
      `/students/${RECORD}/checklist/items/${ITEM}/upload-ticket`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.document?.create).not.toHaveBeenCalled();
  });
});

describe('POST .../complete', () => {
  const QUARANTINE_KEY = `org/${ORG}/quarantine/0f0f0f0f-0000-4000-8000-000000000001`;

  function receivedUpload(document: Record<string, unknown> = {}) {
    const fake = withFile();
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      purpose: 'checklist',
      status: 'pending_check',
      checklistItemId: ITEM,
      serviceAgreementId: null,
      uploadReceivedAt: null,
      ...document,
    });
    fake.tenant.checklistItem?.findUniqueOrThrow?.mockResolvedValue({
      id: ITEM,
      status: 'approved',
    });
    fake.tenant.job?.create?.mockResolvedValue({ id: RECORD });
    return fake;
  }

  const complete = (fake: Fake, store: FakeStorage = createFakeStorage()) =>
    post(routesWith(store), fake, `/students/${RECORD}/documents/${DOCUMENT}/complete`);

  it('records the arrival, queues the check in the same transaction and answers pending', async () => {
    const store = createFakeStorage();
    store.put(QUARANTINE_KEY);
    const fake = receivedUpload();
    const response = await complete(fake, store);
    expect(response.json()).toEqual({
      documentId: DOCUMENT,
      studentId: RECORD,
      outcome: 'pending',
      rejectionReason: null,
    });
    expect(fake.tenant.document?.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DOCUMENT }, data: { uploadReceivedAt: NOW } }),
    );
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          kind: 'document.check',
          payload: { studentId: RECORD, documentId: DOCUMENT },
          resourceType: 'document',
          resourceId: DOCUMENT,
          runAfter: NOW,
          enqueuedByUserId: ACTOR_USER,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.upload_complete']);
  });

  it('scans nothing and changes no file inside the request', async () => {
    const store = createFakeStorage();
    store.put(QUARANTINE_KEY);
    const fake = receivedUpload();
    await complete(fake, store);
    expect([...store.files.keys()]).toEqual([QUARANTINE_KEY]);
    expect(fake.tenant.checklistItem?.updateMany).not.toHaveBeenCalled();
  });

  it.each(['queued', 'running'])('queues nothing more while a check is %s', async (status) => {
    const fake = receivedUpload({ uploadReceivedAt: NOW });
    fake.tenant.job?.findFirst?.mockResolvedValue({
      id: RECORD,
      status,
      attempts: 1,
      lastErrorCode: null,
    });
    const response = await complete(fake);
    expect(response.json()).toMatchObject({ outcome: 'pending' });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('queues the check again after the last one gave up', async () => {
    const fake = receivedUpload({ uploadReceivedAt: NOW });
    fake.tenant.job?.findFirst?.mockResolvedValue({
      id: RECORD,
      status: 'failed',
      attempts: 6,
      lastErrorCode: 'check_unfinished',
    });
    await complete(fake);
    expect(fake.tenant.job?.create).toHaveBeenCalledTimes(1);
  });

  it('refuses an upload that was already checked', async () => {
    const fake = receivedUpload({ status: 'current' });
    const response = await complete(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('refuses an upload for an item that no longer takes a file', async () => {
    const fake = receivedUpload();
    fake.tenant.checklistItem?.findUniqueOrThrow?.mockResolvedValue({
      id: ITEM,
      status: 'not_applicable',
    });
    const response = await complete(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('refuses to sign an agreement for a role that does not manage agreements', async () => {
    const fake = receivedUpload({
      purpose: 'agreement',
      checklistItemId: null,
      serviceAgreementId: RECORD,
    });
    const response = await complete(fake);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });
});

describe('GET .../check', () => {
  const read = (fake: Fake) =>
    call(routesWith(), fake, actorAs('documentation_officer'), {
      method: 'GET',
      url: `/students/${RECORD}/documents/${DOCUMENT}/check`,
    });

  it.each([
    ['current', null, null, 'clean', null],
    ['superseded', null, null, 'clean', null],
    ['rejected', 'malware', null, 'rejected', 'malware'],
    ['pending_check', null, null, 'pending', null],
    ['pending_check', null, 'queued', 'pending', null],
    ['pending_check', null, 'running', 'pending', null],
    ['pending_check', null, 'failed', 'failed', null],
  ])(
    'reports a %s document (job %s, %s) as %s',
    async (status, rejectionReason, jobStatus, outcome, reason) => {
      const fake = withFile();
      fake.tenant.document?.findFirst?.mockResolvedValue({ id: DOCUMENT, status, rejectionReason });
      if (jobStatus) {
        fake.tenant.job?.findFirst?.mockResolvedValue({
          id: RECORD,
          status: jobStatus,
          attempts: 1,
          lastErrorCode: null,
        });
      }
      const response = await read(fake);
      expect(response.json()).toEqual({
        documentId: DOCUMENT,
        studentId: RECORD,
        outcome,
        rejectionReason: reason,
      });
    },
  );
});

describe('POST .../download-link', () => {
  it('links only a released document, for less than the maximum lifetime, and audits it', async () => {
    const store = createFakeStorage();
    const fake = withFile();
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      storageKey: `org/${ORG}/documents/0f0f0f0f-0000-4000-8000-000000000001`,
      storedKind: 'image',
    });
    const response = await post(
      routesWith(store),
      fake,
      `/students/${RECORD}/documents/${DOCUMENT}/download-link`,
    );
    const body = response.json<{ expiresInSeconds: number; url: string }>();
    expect(body.expiresInSeconds).toBeLessThanOrEqual(MAX_DOWNLOAD_LINK_SECONDS);
    expect(store.links).toEqual([
      {
        storageKey: expect.stringContaining('/documents/') as unknown,
        ttlSeconds: body.expiresInSeconds,
      },
    ]);
    expect(fake.tenant.document?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: ['current', 'superseded'] } }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.download']);
  });

  it('refuses a stored key of another organisation', async () => {
    const fake = withFile();
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      storageKey: 'org/bbbbbbbbbbbbbbbbbbbbbbbb/documents/0f0f0f0f-0000-4000-8000-000000000001',
      storedKind: 'image',
    });
    const response = await post(
      routesWith(),
      fake,
      `/students/${RECORD}/documents/${DOCUMENT}/download-link`,
    );
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('bbbbbbbbbbbbbbbbbbbbbbbb');
  });
});

describe('POST .../return', () => {
  function currentDocument(fake: Fake) {
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      status: 'current',
      checklistItemId: ITEM,
    });
    fake.tenant.checklistItem?.findFirst?.mockResolvedValue({
      id: ITEM,
      status: 'in_review',
      currentDocumentId: DOCUMENT,
      inCurrentChecklist: true,
    });
    return fake;
  }

  it('returns the document with the reason the student will see', async () => {
    const fake = currentDocument(withFile());
    const response = await post(
      routesWith(),
      fake,
      `/students/${RECORD}/documents/${DOCUMENT}/return`,
      {
        reason: 'The date of birth differs from the passport. Please upload a ward verification.',
      },
    );
    expect(response.json()).toEqual({ studentId: RECORD, documentId: DOCUMENT });
    expect(fake.tenant.checklistItem?.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM, status: 'in_review', currentDocumentId: DOCUMENT },
      data: expect.objectContaining({ status: 'returned' }) as unknown,
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['document.return']);
  });

  it.each([
    ['a verdict on the document', 'This looks like a forged document'],
    ['an accusation', 'Fraud detected in the bank statement'],
    ['an outcome promise', 'Fix this and your visa is guaranteed'],
  ])('refuses %s without echoing it', async (_label, reason) => {
    const fake = currentDocument(withFile());
    const response = await post(
      routesWith(),
      fake,
      `/students/${RECORD}/documents/${DOCUMENT}/return`,
      {
        reason,
      },
    );
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain(reason);
    expect(fake.tenant.checklistItem?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses to review a superseded version', async () => {
    const fake = withFile();
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      status: 'superseded',
      checklistItemId: ITEM,
    });
    const response = await post(
      routesWith(),
      fake,
      `/students/${RECORD}/documents/${DOCUMENT}/approve`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('POST /students/:studentId/file-approval', () => {
  function withChecklist(fake: Fake, counts: { status: string; count: number }[]) {
    fake.tenant.documentChecklist?.findFirst?.mockResolvedValue({
      id: RECORD,
      generation: 2,
      undetermined: [],
    });
    fake.tenant.checklistItem?.groupBy?.mockResolvedValue(
      counts.map(({ status, count }) => ({ status, _count: { _all: count } })),
    );
    return fake;
  }

  it('approves a file whose every item is approved or not applicable', async () => {
    const fake = withChecklist(withFile(), [
      { status: 'approved', count: 5 },
      { status: 'not_applicable', count: 1 },
    ]);
    fake.tenant.fileApproval?.create?.mockResolvedValue({ id: ITEM });
    const response = await post(routesWith(), fake, `/students/${RECORD}/file-approval`);
    expect(response.json()).toEqual({ studentId: RECORD, approvalId: ITEM });
    expect(fake.tenant.fileApproval?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          approvedByMemberId: ME,
          checklistGeneration: 2,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['file.approve']);
  });

  it.each([
    [
      'items_not_settled',
      [
        { status: 'approved', count: 5 },
        { status: 'uploaded', count: 1 },
      ],
    ],
    ['no_items', []],
  ])('refuses with %s', async (blocker, counts) => {
    const fake = withChecklist(withFile(), counts);
    const response = await post(routesWith(), fake, `/students/${RECORD}/file-approval`);
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'file', message: blocker }] },
    });
    expect(fake.tenant.fileApproval?.create).not.toHaveBeenCalled();
  });

  it('refuses while a pack rule is undetermined', async () => {
    const fake = withChecklist(withFile(), [{ status: 'approved', count: 5 }]);
    fake.tenant.documentChecklist?.findFirst?.mockResolvedValue({
      id: RECORD,
      generation: 1,
      undetermined: [{ ruleId: 'np-noc-bachelor' }],
    });
    const response = await post(routesWith(), fake, `/students/${RECORD}/file-approval`);
    expect(response.json()).toMatchObject({
      error: { issues: [{ message: 'undetermined_rules' }] },
    });
  });

  it('refuses while a finding is open', async () => {
    const fake = withChecklist(withFile(), [{ status: 'approved', count: 5 }]);
    fake.tenant.documentFinding?.count?.mockResolvedValue(1);
    const response = await post(routesWith(), fake, `/students/${RECORD}/file-approval`);
    expect(response.json()).toMatchObject({ error: { issues: [{ message: 'open_findings' }] } });
  });
});

describe('POST /students/:studentId/checklist', () => {
  it('builds the checklist from the packs and stores the versions used, with sealed facts', async () => {
    const fake = withFile();
    fake.tenant.documentChecklist?.create?.mockResolvedValue({ id: RECORD });
    const response = await post(routesWith(), fake, `/students/${RECORD}/checklist`, {
      facts: { 'funding.route': 'loan', 'visa_history.prior_refusal': true },
    });
    expect(response.json()).toEqual({ studentId: RECORD, checklistId: RECORD });
    const created = fake.tenant.documentChecklist?.create?.mock.calls[0]?.[0] as {
      data: { packVersions: { code: string }[]; factsSealed: string; recordedFactNames: string[] };
    };
    expect(created.data.packVersions.map((pack) => pack.code)).toEqual(['np', 'au', 'np-au']);
    expect(created.data.factsSealed).not.toContain('loan');
    expect(created.data.recordedFactNames).toEqual(['funding.route', 'visa_history.prior_refusal']);
    const items = fake.tenant.checklistItem?.createMany?.mock.calls[0]?.[0] as {
      data: { documentType: string }[];
    };
    expect(items.data.map((item) => item.documentType)).toContain('np.mortgage_deed');
    expect(auditActionsOf(fake.tenant)).toEqual(['checklist.generate']);
  });

  it('asks for the destination before building a checklist', async () => {
    const fake = withFile();
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      destinationCountry: null,
    });
    const response = await post(routesWith(), fake, `/students/${RECORD}/checklist`, {
      facts: {},
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});
