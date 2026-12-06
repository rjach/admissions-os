import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey } from '../../platform/field-encryption';
import { auditActionsOf } from '../../test/fake-tenant';
import {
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
import { SYNTHETIC } from '../../test/synthetic';
import { AI_PURPOSES, type AiGatewayDeps } from '../ai';
import { sealFindingValues, sealReadValues } from './document-ai-records';
import { documentAiRoutes } from './document-ai.routes';

const FINDING = '444444444444444444444444';
const EXTRACTION = '555555555555555555555555';
const DOCUMENT = '222222222222222222222222';
const ITEM = '111111111111111111111111';
const NOW = new Date('2026-12-06T10:00:00.000Z');
const FIELD_KEY = deriveFieldKey(randomBytes(32));
const routes = documentAiRoutes({ fieldKey: FIELD_KEY, clock: () => NOW });

describeRouteContracts(routes, [
  {
    name: 'GET /students/:studentId/document-ai',
    method: 'GET',
    url: `/students/${RECORD}/document-ai`,
    action: 'document_ai.read',
    invalid: { url: '/students/SYNTHETIC-ID/document-ai', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'GET /students/:studentId/documents/:documentId/ai',
    method: 'GET',
    url: `/students/${RECORD}/documents/${DOCUMENT}/ai`,
    action: 'document_ai.read',
    invalid: { url: `/students/${RECORD}/documents/SYNTHETIC-DOC/ai`, echo: 'SYNTHETIC-DOC' },
    readsRecord: true,
  },
  {
    name: 'GET /students/:studentId/findings',
    method: 'GET',
    url: `/students/${RECORD}/findings`,
    action: 'document_ai.read',
    invalid: {
      url: `/students/${RECORD}/findings?status=SYNTHETIC-STATUS`,
      echo: 'SYNTHETIC-STATUS',
    },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/extractions/:extractionId/reveal',
    method: 'POST',
    url: `/students/${RECORD}/extractions/${EXTRACTION}/reveal`,
    action: 'document_ai.reveal',
    invalid: { url: `/students/${RECORD}/extractions/SYNTHETIC-EX/reveal`, echo: 'SYNTHETIC-EX' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/findings/:findingId/reveal',
    method: 'POST',
    url: `/students/${RECORD}/findings/${FINDING}/reveal`,
    action: 'document_ai.reveal',
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/findings/:findingId/decision',
    method: 'POST',
    url: `/students/${RECORD}/findings/${FINDING}/decision`,
    action: 'finding.decide',
    body: { outcome: 'resolved', reason: 'Synthetic reason text' },
    invalid: {
      body: { outcome: 'SYNTHETIC-OUTCOME', reason: 'Synthetic reason' },
      echo: 'SYNTHETIC-OUTCOME',
    },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/findings/:findingId/decision with an organisation',
    method: 'POST',
    url: `/students/${RECORD}/findings/${FINDING}/decision`,
    action: 'finding.decide',
    body: { outcome: 'resolved', reason: 'Synthetic reason text' },
    invalid: { body: { outcome: 'resolved', reason: 'Synthetic reason', orgId: ORG }, echo: ORG },
  },
  {
    name: 'POST /students/:studentId/documents/:documentId/read',
    method: 'POST',
    url: `/students/${RECORD}/documents/${DOCUMENT}/read`,
    action: 'document_ai.run',
    invalid: { url: `/students/${RECORD}/documents/SYNTHETIC-DOC/read`, echo: 'SYNTHETIC-DOC' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/consistency-checks',
    method: 'POST',
    url: `/students/${RECORD}/consistency-checks`,
    action: 'document_ai.run',
    readsRecord: true,
  },
]);

/** A fake with a visible student. */
function withFile(fake: Fake = fakeWithMember()): Fake {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    destinationCountry: 'AU',
  });
  return fake;
}

function request(fake: Fake, method: 'GET' | 'POST', url: string, body?: unknown) {
  return call(routes, fake, actorAs('documentation_officer'), { method, url, body });
}

const PASSPORT_VALUES = [
  {
    key: 'passport_number' as const,
    valueAsWritten: SYNTHETIC.passportNumber,
    script: null,
    date: null,
  },
  {
    key: 'date_of_birth' as const,
    valueAsWritten: '01 AUG 2002',
    script: null,
    date: { calendar: 'AD' as const, year: 2002, month: 8, day: 1 },
  },
];

const STORED_FIELDS = [
  {
    key: 'passport_number',
    status: 'read',
    confidence: 'high',
    calendar: null,
    page: 1,
    region: { x: 0.1, y: 0.2, width: 0.3, height: 0.04 },
    needsPerson: false,
  },
  {
    key: 'date_of_birth',
    status: 'read',
    confidence: 'low',
    calendar: 'AD',
    page: 1,
    region: null,
    needsPerson: true,
  },
];

function readingRow() {
  return {
    id: EXTRACTION,
    documentId: DOCUMENT,
    documentType: 'np.passport',
    model: 'claude-opus-5-5',
    promptVersion: '1',
    requestedByMemberId: ME,
    createdAt: NOW,
    readability: 'readable',
    qualityNotes: ['blurry', 'not-a-note'],
    instructionsFound: false,
    fields: STORED_FIELDS,
    valuesSealed: sealReadValues(FIELD_KEY, ORG, PASSPORT_VALUES),
  };
}

describe('GET /students/:studentId/document-ai', () => {
  it('shows each current document with its reading, masked, and says AI reading is unavailable', async () => {
    const fake = withFile();
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.passport', nameEn: 'Passport', currentDocumentId: DOCUMENT },
      {
        id: RECORD,
        documentType: 'np.bank_statement',
        nameEn: 'Bank statement',
        currentDocumentId: null,
      },
    ]);
    fake.tenant.documentExtraction?.findMany?.mockResolvedValue([readingRow()]);
    fake.tenant.documentFinding?.count?.mockResolvedValue(2);

    const response = await request(fake, 'GET', `/students/${RECORD}/document-ai`);

    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      studentId: RECORD,
      aiReading: { available: false, reason: 'not_set_up' },
      openFindingCount: 2,
      documents: [
        {
          documentId: DOCUMENT,
          checklistItemId: ITEM,
          readable: true,
          extraction: {
            aiProduced: true,
            qualityNotes: ['blurry'],
            needsPersonCount: 1,
          },
        },
      ],
    });
    expect(response.body).not.toContain(SYNTHETIC.passportNumber);
    expect(response.body).not.toContain('valuesSealed');
    expect(response.body).toContain('do not check whether a document is authentic');
  });
});

describe('POST /students/:studentId/extractions/:extractionId/reveal', () => {
  it('returns the values as written, with the AD date normalised, and writes extraction.reveal', async () => {
    const fake = withFile();
    fake.tenant.documentExtraction?.findFirst?.mockResolvedValue({
      id: EXTRACTION,
      valuesSealed: readingRow().valuesSealed,
    });

    const response = await request(
      fake,
      'POST',
      `/students/${RECORD}/extractions/${EXTRACTION}/reveal`,
    );

    expect(response.json()).toEqual({
      studentId: RECORD,
      extractionId: EXTRACTION,
      aiProduced: true,
      values: [
        {
          key: 'passport_number',
          valueAsWritten: SYNTHETIC.passportNumber,
          script: null,
          date: null,
        },
        {
          key: 'date_of_birth',
          valueAsWritten: '01 AUG 2002',
          script: null,
          date: { calendar: 'AD', year: 2002, month: 8, day: 1, normalisedAd: '2002-08-01' },
        },
      ],
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['extraction.reveal']);
  });

  it('refuses a value sealed for another organisation', async () => {
    const fake = withFile();
    fake.tenant.documentExtraction?.findFirst?.mockResolvedValue({
      id: EXTRACTION,
      valuesSealed: sealReadValues(FIELD_KEY, 'ffffffffffffffffffffffff', PASSPORT_VALUES),
    });
    const response = await request(
      fake,
      'POST',
      `/students/${RECORD}/extractions/${EXTRACTION}/reveal`,
    );
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain(SYNTHETIC.passportNumber);
  });
});

describe('GET /students/:studentId/findings', () => {
  it('lists findings with plain-words observations and no values', async () => {
    const fake = withFile();
    fake.tenant.documentFinding?.findMany?.mockResolvedValue([
      {
        id: FINDING,
        studentId: RECORD,
        checkCode: 'field_differs',
        source: 'rule',
        severity: 'warning',
        fieldPaths: ['date_of_birth'],
        documentIds: [DOCUMENT, EXTRACTION],
        status: 'open',
        resolutionNote: null,
        resolvedByMemberId: null,
        resolvedAt: null,
        createdAt: NOW,
        valuesSealed: 'must-not-leave',
      },
    ]);
    fake.tenant.document?.findMany?.mockResolvedValue([
      { id: DOCUMENT, checklistItemId: ITEM },
      { id: EXTRACTION, checklistItemId: RECORD },
    ]);
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.passport', nameEn: 'Passport' },
      { id: RECORD, documentType: 'np.citizenship', nameEn: 'Citizenship certificate' },
    ]);

    const response = await request(fake, 'GET', `/students/${RECORD}/findings?status=open`);

    expect(response.json()).toEqual({
      items: [
        {
          id: FINDING,
          studentId: RECORD,
          checkCode: 'field_differs',
          source: 'rule',
          aiProduced: true,
          severity: 'warning',
          fieldKeys: ['date_of_birth'],
          documents: [
            { documentId: DOCUMENT, documentType: 'np.passport' },
            { documentId: EXTRACTION, documentType: 'np.citizenship' },
          ],
          observationEn:
            'Date of birth differs between the passport and the citizenship certificate.',
          status: 'open',
          resolutionNote: null,
          decidedBy: null,
          decidedAt: null,
          createdAt: NOW.toISOString(),
        },
      ],
      nextCursor: null,
    });
  });

  it('refuses a cursor that is not from a previous page', async () => {
    const response = await request(
      withFile(),
      'GET',
      `/students/${RECORD}/findings?cursor=SYNTHETIC-CURSOR`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC-CURSOR');
  });
});

describe('POST /students/:studentId/findings/:findingId/reveal', () => {
  it('returns the two compared values and writes finding.reveal', async () => {
    const fake = withFile();
    const values = [
      {
        documentId: DOCUMENT,
        key: 'date_of_birth' as const,
        valueAsWritten: '01 AUG 2002',
        calendar: 'AD' as const,
        normalisedAd: '2002-08-01',
      },
      {
        documentId: EXTRACTION,
        key: 'date_of_birth' as const,
        valueAsWritten: '2059-04-12',
        calendar: 'BS' as const,
        normalisedAd: null,
      },
    ];
    fake.tenant.documentFinding?.findFirst?.mockResolvedValue({
      id: FINDING,
      valuesSealed: sealFindingValues(FIELD_KEY, ORG, values),
    });
    const response = await request(fake, 'POST', `/students/${RECORD}/findings/${FINDING}/reveal`);
    expect(response.json()).toEqual({ studentId: RECORD, findingId: FINDING, values });
    expect(auditActionsOf(fake.tenant)).toEqual(['finding.reveal']);
  });
});

describe('POST /students/:studentId/findings/:findingId/decision', () => {
  const url = `/students/${RECORD}/findings/${FINDING}/decision`;

  it('records the named person, the outcome and the reason, and writes finding.decide', async () => {
    const fake = withFile();
    fake.tenant.documentFinding?.findFirst?.mockResolvedValue({ id: FINDING, status: 'open' });
    const response = await request(fake, 'POST', url, {
      outcome: 'accepted',
      reason: 'Spelling variation; name verification letter on file',
    });
    expect(response.json()).toEqual({ studentId: RECORD, findingId: FINDING, status: 'accepted' });
    expect(fake.tenant.documentFinding?.updateMany).toHaveBeenCalledWith({
      where: { id: FINDING, status: 'open' },
      data: {
        status: 'accepted',
        resolutionNote: 'Spelling variation; name verification letter on file',
        resolvedByMemberId: ME,
        resolvedAt: NOW,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['finding.decide']);
  });

  it('refuses a finding that is already decided', async () => {
    const fake = withFile();
    fake.tenant.documentFinding?.findFirst?.mockResolvedValue({ id: FINDING, status: 'resolved' });
    const response = await request(fake, 'POST', url, {
      outcome: 'resolved',
      reason: 'Synthetic reason',
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('answers conflict when someone else decided it meanwhile', async () => {
    const fake = withFile();
    fake.tenant.documentFinding?.findFirst?.mockResolvedValue({ id: FINDING, status: 'open' });
    fake.tenant.documentFinding?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await request(fake, 'POST', url, {
      outcome: 'resolved',
      reason: 'Synthetic reason',
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses a reason that judges the document, without echoing it', async () => {
    const fake = withFile();
    fake.tenant.documentFinding?.findFirst?.mockResolvedValue({ id: FINDING, status: 'open' });
    const response = await request(fake, 'POST', url, {
      outcome: 'resolved',
      reason: 'The SYNTHETIC passport looks fake',
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC passport');
    expect(fake.tenant.documentFinding?.updateMany).not.toHaveBeenCalled();
  });
});

describe('POST /students/:studentId/consistency-checks', () => {
  it('opens a finding for a date that differs, seals the values, and writes consistency.run', async () => {
    const fake = withFile();
    const SECOND_DOCUMENT = '666666666666666666666666';
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.passport', nameEn: 'Passport', currentDocumentId: DOCUMENT },
      {
        id: RECORD,
        documentType: 'np.plus2',
        nameEn: '+2 transcript',
        currentDocumentId: SECOND_DOCUMENT,
      },
    ]);
    const dateField = {
      key: 'date_of_birth',
      status: 'read',
      confidence: 'high',
      calendar: 'AD',
      page: 1,
      region: null,
      needsPerson: false,
    };
    const dateValue = (day: number) => [
      {
        key: 'date_of_birth' as const,
        valueAsWritten: `2002-08-0${String(day)}`,
        script: null,
        date: { calendar: 'AD' as const, year: 2002, month: 8, day },
      },
    ];
    fake.tenant.documentExtraction?.findMany?.mockResolvedValue([
      {
        id: EXTRACTION,
        documentId: DOCUMENT,
        checklistItemId: ITEM,
        documentType: 'np.passport',
        readability: 'readable',
        instructionsFound: false,
        fields: [dateField],
        valuesSealed: sealReadValues(FIELD_KEY, ORG, dateValue(1)),
      },
      {
        id: FINDING,
        documentId: SECOND_DOCUMENT,
        checklistItemId: RECORD,
        documentType: 'np.plus2',
        readability: 'readable',
        instructionsFound: false,
        fields: [dateField],
        valuesSealed: sealReadValues(FIELD_KEY, ORG, dateValue(2)),
      },
    ]);

    const response = await request(fake, 'POST', `/students/${RECORD}/consistency-checks`);

    expect(response.json()).toEqual({
      studentId: RECORD,
      extractionsCompared: 2,
      findingsOpened: 1,
      findingsOutdated: 0,
    });
    const created = fake.tenant.documentFinding?.createMany?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>[];
    };
    expect(created.data).toHaveLength(1);
    expect(created.data[0]).toMatchObject({
      orgId: ORG,
      studentId: RECORD,
      checkCode: 'field_differs',
      source: 'rule',
      fieldPaths: ['date_of_birth'],
      documentIds: [DOCUMENT, SECOND_DOCUMENT],
      dedupeKey: `field_differs|date_of_birth|${DOCUMENT}+${SECOND_DOCUMENT}`,
      aiRunId: null,
    });
    expect(JSON.stringify(created.data)).not.toContain('2002-08-0');
    expect(auditActionsOf(fake.tenant)).toEqual(['consistency.run']);
  });

  it('does not raise a finding again, and outdates an open one naming a replaced document', async () => {
    const fake = withFile();
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([]);
    fake.tenant.documentFinding?.findMany?.mockResolvedValue([
      { id: FINDING, status: 'open', source: 'rule', dedupeKey: 'x', documentIds: [DOCUMENT] },
      {
        id: EXTRACTION,
        status: 'resolved',
        source: 'rule',
        dedupeKey: 'y',
        documentIds: [DOCUMENT],
      },
    ]);

    const response = await request(fake, 'POST', `/students/${RECORD}/consistency-checks`);

    expect(response.json()).toMatchObject({ findingsOpened: 0, findingsOutdated: 1 });
    expect(fake.tenant.documentFinding?.createMany).not.toHaveBeenCalled();
    expect(fake.tenant.documentFinding?.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [FINDING] }, status: 'open' },
      data: { status: 'outdated' },
    });
  });

  it('keeps an open model finding when only code ran', async () => {
    const fake = withFile();
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.passport', nameEn: 'Passport', currentDocumentId: DOCUMENT },
    ]);
    fake.tenant.documentFinding?.findMany?.mockResolvedValue([
      { id: FINDING, status: 'open', source: 'model', dedupeKey: 'z', documentIds: [DOCUMENT] },
    ]);
    const response = await request(fake, 'POST', `/students/${RECORD}/consistency-checks`);
    expect(response.json()).toMatchObject({ findingsOutdated: 0 });
  });
});

/** Gateway dependencies with every switch on; a test turns one off. Never calls a model. */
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
    provider: { complete: () => Promise.reject(new Error('no model call inside a request')) },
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

function withAi(overrides: Partial<AiGatewayDeps> = {}) {
  return documentAiRoutes({ fieldKey: FIELD_KEY, clock: () => NOW, ai: gateway(overrides) });
}

function withCurrentPassport(fake: Fake = withFile()): Fake {
  fake.tenant.document?.findFirst?.mockResolvedValue({ id: DOCUMENT, checklistItemId: ITEM });
  fake.tenant.checklistItem?.findFirst?.mockResolvedValue({ documentType: 'np.passport' });
  fake.tenant.job?.create?.mockResolvedValue({ id: FINDING });
  return fake;
}

const readUrl = `/students/${RECORD}/documents/${DOCUMENT}/read`;
const asOfficer = actorAs('documentation_officer');

describe('POST /students/:studentId/documents/:documentId/read', () => {
  it('queues a reading for the job runner, calls no model, and writes document.read_request', async () => {
    const fake = withCurrentPassport();
    const response = await call(withAi(), fake, asOfficer, { method: 'POST', url: readUrl });
    expect(response.json()).toEqual({ studentId: RECORD, documentId: DOCUMENT, status: 'queued' });
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'document.extract',
          payload: { studentId: RECORD, documentId: DOCUMENT },
          orgId: ORG,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.read_request']);
  });

  it('does not queue a second reading while one is waiting', async () => {
    const fake = withCurrentPassport();
    fake.tenant.job?.findFirst?.mockResolvedValue({
      id: FINDING,
      status: 'running',
      attempts: 1,
      lastErrorCode: null,
    });
    const response = await call(withAi(), fake, asOfficer, { method: 'POST', url: readUrl });
    expect(response.json()).toMatchObject({ status: 'running' });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it.each([
    ['the AI flag is off for the organisation', { isKillSwitchOn: () => Promise.resolve(true) }],
    ['the student has not consented', { hasAiConsent: () => Promise.resolve(false) }],
    ['no provider is set up', { provider: undefined }],
  ])('refuses at once, queuing nothing, when %s', async (_case, overrides) => {
    const fake = withCurrentPassport();
    const response = await call(withAi(overrides), fake, asOfficer, {
      method: 'POST',
      url: readUrl,
    });
    expect(response.json()).toMatchObject({ error: { code: 'ai_unavailable' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses when no gateway is configured', async () => {
    const fake = withCurrentPassport();
    const response = await request(fake, 'POST', readUrl);
    expect(response.json()).toMatchObject({ error: { code: 'ai_unavailable' } });
  });

  it('refuses a document type AI does not read', async () => {
    const fake = withCurrentPassport();
    fake.tenant.checklistItem?.findFirst?.mockResolvedValue({ documentType: 'np.bank_statement' });
    const response = await call(withAi(), fake, asOfficer, { method: 'POST', url: readUrl });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('answers not_found for a document that is not the student’s current file', async () => {
    const fake = withCurrentPassport();
    fake.tenant.document?.findFirst?.mockResolvedValue(null);
    const response = await call(withAi(), fake, asOfficer, { method: 'POST', url: readUrl });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('GET /students/:studentId/document-ai with the gateway', () => {
  function fileWithPassport(): Fake {
    const fake = withFile();
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.passport', nameEn: 'Passport', currentDocumentId: DOCUMENT },
    ]);
    return fake;
  }
  const fileUrl = `/students/${RECORD}/document-ai`;

  it('says AI reading is turned off, in plain words, before any other reason', async () => {
    const response = await call(
      withAi({
        isKillSwitchOn: () => Promise.resolve(true),
        provider: undefined,
        hasAiConsent: () => Promise.resolve(false),
      }),
      fileWithPassport(),
      asOfficer,
      { method: 'GET', url: fileUrl },
    );
    expect(response.json()).toMatchObject({
      aiReading: {
        available: false,
        reason: 'turned_off',
        explanationEn: expect.stringContaining('turned off') as unknown,
      },
    });
  });

  it('says AI reading is available when every switch is on and consent is recorded', async () => {
    const response = await call(withAi(), fileWithPassport(), asOfficer, {
      method: 'GET',
      url: fileUrl,
    });
    expect(response.json()).toMatchObject({ aiReading: { available: true, reason: null } });
  });

  it.each([
    ['queued', null, { status: 'queued', failure: null }],
    ['failed', 'consent_missing', { status: 'failed', failure: 'consent_missing' }],
    ['failed', 'timeout', { status: 'failed', failure: 'ai_did_not_answer' }],
    ['failed', 'SOMETHING_ELSE', { status: 'failed', failure: 'something_went_wrong' }],
    ['succeeded', null, null],
  ])('shows a %s reading job (%s) on its document', async (status, code, expected) => {
    const fake = fileWithPassport();
    fake.tenant.job?.findMany?.mockResolvedValue([
      { id: FINDING, resourceId: DOCUMENT, status, attempts: 1, lastErrorCode: code },
    ]);
    const response = await call(withAi(), fake, asOfficer, { method: 'GET', url: fileUrl });
    expect(response.json()).toMatchObject({
      documents: [{ documentId: DOCUMENT, reading: expected }],
    });
  });
});
