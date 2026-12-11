import { createHash, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { AI_PURPOSES, type AiGatewayDeps } from '../ai';
import { runWithContext } from '../../platform/context';
import type { TenantDb } from '../../platform/db/database';
import { deriveFieldKey } from '../../platform/field-encryption';
import { JobError, systemActor, type JobContext } from '../../platform/jobs';
import { createLogger } from '../../platform/logger';
import { ProviderError } from '../ai/provider';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { ACTOR_USER, ME, ORG, RECORD } from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import {
  runDocumentCompare,
  runDocumentExtract,
  type DocumentJobDependencies,
} from './document-jobs';

const DOCUMENT = '222222222222222222222222';
const ITEM = '111111111111111111111111';
const JOB = '444444444444444444444444';
const NOW = new Date('2026-12-06T10:00:00.000Z');
const FIELD_KEY = deriveFieldKey(randomBytes(32));
const FILE = Buffer.from('%PDF-1.7 synthetic passport', 'latin1');

function field(key: string, value: string | null) {
  return {
    key,
    status: value === null ? 'not_present' : 'read',
    valueAsWritten: value,
    script: value === null ? null : 'latin',
    date: null,
    confidence: value === null ? null : 'high',
    page: value === null ? null : 1,
    region: null,
  };
}

const PASSPORT_ANSWER = {
  readability: 'readable',
  qualityNotes: [],
  instructionsFound: false,
  fields: [
    field('surname', 'ZERO'),
    field('given_names', 'SYNTHETIC STUDENT'),
    field('date_of_birth', null),
    field('passport_number', SYNTHETIC.passportNumber),
    field('date_of_issue', null),
    field('date_of_expiry', null),
    field('place_of_issue', null),
  ],
};

function gateway(
  overrides: Partial<AiGatewayDeps> = {},
  answer: () => Promise<unknown> = () => Promise.resolve(PASSPORT_ANSWER),
) {
  const complete = vi.fn(async () => ({
    text: JSON.stringify(await answer()),
    stopReason: 'end_turn' as const,
    inputTokens: 2_000,
    outputTokens: 300,
  }));
  const deps: AiGatewayDeps = {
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
    provider: { complete },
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
  return { deps, complete };
}

function setUp<TPayload>(payload: TPayload) {
  const fake = flexibleFakeDatabase();
  fake.tenant.document?.findFirst?.mockResolvedValue({
    id: DOCUMENT,
    checklistItemId: ITEM,
    storageKey: `org/${ORG}/documents/synthetic-file`,
    storedKind: 'image',
    format: 'pdf',
    pages: 1,
    bytes: FILE.length,
    sha256: createHash('sha256').update(FILE).digest('hex'),
  });
  fake.tenant.checklistItem?.findFirst?.mockResolvedValue({
    id: ITEM,
    documentType: 'np.passport',
  });
  fake.tenant.documentExtraction?.create?.mockResolvedValue({ id: 'b'.repeat(24) });
  fake.tenant.membership?.findMany?.mockResolvedValue([
    { id: ME, userId: ACTOR_USER, displayName: 'Synthetic officer' },
  ]);
  fake.tenant.student?.findFirst?.mockResolvedValue({ id: RECORD });
  fake.tenant.job?.create?.mockResolvedValue({ id: JOB });
  const completeIn = vi.fn(() => Promise.resolve());
  const context: JobContext<TPayload> = {
    job: { id: JOB, kind: 'document.extract', orgId: ORG, attempt: 1, maxAttempts: 3 },
    payload,
    enqueuedByUserId: ACTOR_USER,
    actor: systemActor(ORG),
    db: fake.tenant as unknown as TenantDb,
    requestId: `job:${JOB}`,
    now: () => NOW,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    signal: new AbortController().signal,
    completeIn,
    holdLeaseIn: vi.fn(() => Promise.resolve()),
  };
  return { fake, context, completeIn };
}

function depsWith(ai: AiGatewayDeps | undefined): DocumentJobDependencies {
  return {
    storage: {
      createUploadTicket: vi.fn(),
      createDownloadUrl: vi.fn(),
      describe: vi.fn(),
      openReadStream: vi.fn(() => Promise.resolve(Readable.from([FILE]))),
      release: vi.fn(),
      remove: vi.fn(),
      storeExport: vi.fn(),
      createExportDownloadUrl: vi.fn(),
      removeExport: vi.fn(),
    },
    scan: vi.fn(),
    logger: createLogger({ level: 'silent', pretty: false }),
    fieldKey: FIELD_KEY,
    ...(ai ? { ai } : {}),
  };
}

function asSystem<T>(work: () => Promise<T>): Promise<T> {
  return runWithContext({ requestId: `job:${JOB}`, actor: systemActor(ORG) }, work);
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

const EXTRACT_PAYLOAD = { studentId: RECORD, documentId: DOCUMENT };

describe('the document.extract job', () => {
  it('saves the reading for the person who asked, audits it as the system and queues the comparison', async () => {
    const { fake, context, completeIn } = setUp(EXTRACT_PAYLOAD);
    const ai = gateway();
    await asSystem(() => runDocumentExtract(context, depsWith(ai.deps)));
    expect(ai.complete).toHaveBeenCalledTimes(1);
    expect(fake.tenant.documentExtraction?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          documentId: DOCUMENT,
          requestedByMemberId: ME,
          current: true,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['document.extract']);
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'document.compare',
          payload: { studentId: RECORD },
        }) as unknown,
      }),
    );
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('ends without a model call or retry when the AI flag is off', async () => {
    const { fake, context } = setUp(EXTRACT_PAYLOAD);
    const ai = gateway({ isKillSwitchOn: () => Promise.resolve(true) });
    const error = await jobError(asSystem(() => runDocumentExtract(context, depsWith(ai.deps))));
    expect([error.code, error.retry]).toEqual(['disabled', false]);
    expect(ai.complete).not.toHaveBeenCalled();
    expect(fake.tenant.documentExtraction?.create).not.toHaveBeenCalled();
  });

  it('ends without retrying when the student has not consented', async () => {
    const { context } = setUp(EXTRACT_PAYLOAD);
    const ai = gateway({ hasAiConsent: () => Promise.resolve(false) });
    const error = await jobError(asSystem(() => runDocumentExtract(context, depsWith(ai.deps))));
    expect([error.code, error.retry]).toEqual(['consent_missing', false]);
  });

  it('retries when the provider times out', async () => {
    const { context } = setUp(EXTRACT_PAYLOAD);
    const ai = gateway({}, () => Promise.reject(new ProviderError('timeout', 'synthetic')));
    const error = await jobError(asSystem(() => runDocumentExtract(context, depsWith(ai.deps))));
    expect([error.code, error.retry]).toEqual(['timeout', true]);
  });

  it('ends without retrying when the document was replaced before it was read', async () => {
    const { fake, context } = setUp(EXTRACT_PAYLOAD);
    fake.tenant.document?.findFirst?.mockResolvedValue(null);
    const error = await jobError(
      asSystem(() => runDocumentExtract(context, depsWith(gateway().deps))),
    );
    expect([error.code, error.retry]).toEqual(['document_not_current', false]);
  });

  it('ends as not set up when there is no gateway', async () => {
    const { context } = setUp(EXTRACT_PAYLOAD);
    const error = await jobError(asSystem(() => runDocumentExtract(context, depsWith(undefined))));
    expect([error.code, error.retry]).toEqual(['unavailable', false]);
  });
});

describe('the document.compare job', () => {
  it('records the comparison and audits consistency.run as the system', async () => {
    const { fake, context, completeIn } = setUp({ studentId: RECORD });
    await asSystem(() => runDocumentCompare(context, depsWith(gateway().deps)));
    expect(auditActionsOf(fake.tenant)).toEqual(['consistency.run']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('compares by code only, calling no model, when AI is not available for the student', async () => {
    const { fake, context } = setUp({ studentId: RECORD });
    const ai = gateway({ hasAiConsent: () => Promise.resolve(false) });
    await asSystem(() => runDocumentCompare(context, depsWith(ai.deps)));
    expect(ai.complete).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual(['consistency.run']);
  });

  it('ends without retrying for a student who is not there', async () => {
    const { fake, context } = setUp({ studentId: RECORD });
    fake.tenant.student?.findFirst?.mockResolvedValue(null);
    const error = await jobError(asSystem(() => runDocumentCompare(context, depsWith(undefined))));
    expect([error.code, error.retry]).toEqual(['student_not_found', false]);
  });
});
