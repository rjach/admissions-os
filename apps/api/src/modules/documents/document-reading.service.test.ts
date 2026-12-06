import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { READABLE_DOCUMENT_TYPES } from '@aos/shared';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { AI_PURPOSES, AiGatewayError, type AiGatewayDeps } from '../ai';
import { runWithContext } from '../../platform/context';
import { deriveFieldKey } from '../../platform/field-encryption';
import { AppError } from '../../platform/errors';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { actorAs, BRANCH, ME, ORG, RECORD } from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { checkConsistency, type ReadingForCheck } from './consistency';
import { openReadValues } from './document-ai-records';
import { extractDocument, modelNameComparer } from './document-reading.service';
import { type StaffFileWork } from './file-work';

const DOCUMENT = '222222222222222222222222';
const ITEM = '111111111111111111111111';
const NOW = new Date('2026-12-06T10:00:00.000Z');
const FIELD_KEY = deriveFieldKey(randomBytes(32));
const FILE = Buffer.from('%PDF-1.7 synthetic passport', 'latin1');

interface ScriptedCall {
  system: string;
  userMessage: string;
  attachment?: { mediaType: string; base64: string };
}

function gateway(answers: unknown[], overrides: Partial<AiGatewayDeps> = {}) {
  const calls: ScriptedCall[] = [];
  const recorded: string[] = [];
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
      monthlyBudgetMinorUnits: 10_000,
    },
    provider: {
      complete: (request) => {
        calls.push(request);
        const next = answers.shift();
        return Promise.resolve({
          text: JSON.stringify(next),
          stopReason: 'end_turn',
          inputTokens: 2_000,
          outputTokens: 300,
        });
      },
    },
    runs: {
      reserve: () => Promise.resolve(true),
      committedSpend: () => Promise.resolve(0),
      settle: () => Promise.resolve(),
      record: (_orgId, run) => {
        recorded.push(run.outcome);
        return Promise.resolve('a'.repeat(24));
      },
    },
    isKillSwitchOn: () => Promise.resolve(false),
    hasAiConsent: () => Promise.resolve(true),
    now: () => NOW,
    ...overrides,
  };
  return { deps, calls, recorded };
}

function field(key: string, value: string | null, extra: Record<string, unknown> = {}) {
  return {
    key,
    status: value === null ? 'not_present' : 'read',
    valueAsWritten: value,
    script: null,
    date: null,
    confidence: value === null ? null : 'high',
    page: value === null ? null : 1,
    region: null,
    ...extra,
  };
}

function passportAnswer(overrides: Record<string, unknown> = {}) {
  return {
    readability: 'readable',
    qualityNotes: [],
    instructionsFound: false,
    fields: [
      field('surname', 'ZERO', { script: 'latin' }),
      field('given_names', 'SYNTHETIC STUDENT', { script: 'latin', confidence: 'low' }),
      field('date_of_birth', '30 FEB 2002', {
        date: { calendar: 'AD', year: 2002, month: 2, day: 30 },
      }),
      field('passport_number', SYNTHETIC.passportNumber),
      field('date_of_issue', null),
      field('date_of_expiry', null),
      field('place_of_issue', null),
    ],
    ...overrides,
  };
}

function storage(bytes: Buffer = FILE) {
  return { openReadStream: vi.fn(() => Promise.resolve(Readable.from([bytes]))) };
}

function setUp(document: Record<string, unknown> = {}, documentType = 'np.passport') {
  const fake = flexibleFakeDatabase();
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    destinationCountry: 'AU',
  });
  fake.tenant.document?.findFirst?.mockResolvedValue({
    id: DOCUMENT,
    checklistItemId: ITEM,
    storageKey: `org/${ORG}/documents/synthetic-file`,
    storedKind: 'image',
    format: 'pdf',
    pages: 1,
    bytes: FILE.length,
    sha256: createHash('sha256').update(FILE).digest('hex'),
    ...document,
  });
  fake.tenant.checklistItem?.findFirst?.mockResolvedValue({ id: ITEM, documentType });
  fake.tenant.documentExtraction?.create?.mockResolvedValue({ id: 'b'.repeat(24) });
  const work = {
    db: fake.tenant,
    actor: actorAs('documentation_officer'),
    auditActor: actorAs('documentation_officer'),
    memberId: ME,
    requestId: 'test',
    now: NOW,
  } as unknown as StaffFileWork;
  return { fake, work };
}

function asOfficer<T>(work: () => Promise<T>): Promise<T> {
  return runWithContext({ requestId: 'test', actor: actorAs('documentation_officer') }, work);
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected a failure');
}

const REQUEST = { studentId: RECORD, documentId: DOCUMENT };

describe('extractDocument', () => {
  it('sends the checked file for one student and saves the reading against it, values sealed', async () => {
    const { fake, work } = setUp();
    const ai = gateway([passportAnswer()]);
    const files = storage();

    const result = await asOfficer(() =>
      extractDocument(work, { ai: ai.deps, storage: files, fieldKey: FIELD_KEY }, REQUEST),
    );

    expect(result).toEqual({
      studentId: RECORD,
      documentId: DOCUMENT,
      extractionId: 'b'.repeat(24),
    });
    expect(ai.calls[0]?.attachment).toEqual({
      mediaType: 'application/pdf',
      base64: FILE.toString('base64'),
    });
    expect(fake.tenant.documentExtraction?.updateMany).toHaveBeenCalledWith({
      where: { documentId: DOCUMENT, current: true },
      data: { current: false },
    });
    const data = (
      fake.tenant.documentExtraction?.create?.mock.calls[0]?.[0] as {
        data: Record<string, unknown> & {
          valuesSealed: string;
          fields: { key: string; needsPerson: boolean }[];
        };
      }
    ).data;
    expect(data).toMatchObject({
      orgId: ORG,
      studentId: RECORD,
      documentId: DOCUMENT,
      checklistItemId: ITEM,
      aiRunId: 'a'.repeat(24),
      model: 'claude-opus-5-5',
      promptVersion: '1',
      current: true,
      requestedByMemberId: ME,
    });
    expect(JSON.stringify(data)).not.toContain(SYNTHETIC.passportNumber);
    expect(openReadValues(FIELD_KEY, ORG, data.valuesSealed).map((value) => value.key)).toEqual([
      'surname',
      'given_names',
      'date_of_birth',
      'passport_number',
    ]);
    // Low confidence and a day that does not exist both go to a person.
    expect(data.fields.filter((entry) => entry.needsPerson).map((entry) => entry.key)).toEqual([
      'given_names',
      'date_of_birth',
    ]);
  });

  it('refuses without the student’s consent, before calling the model, and saves nothing', async () => {
    const { fake, work } = setUp();
    const ai = gateway([passportAnswer()], { hasAiConsent: () => Promise.resolve(false) });
    const files = storage();
    const error = await failure(
      asOfficer(() =>
        extractDocument(work, { ai: ai.deps, storage: files, fieldKey: FIELD_KEY }, REQUEST),
      ),
    );
    expect(error).toBeInstanceOf(AiGatewayError);
    expect(error.code).toBe('ai_unavailable');
    expect(ai.calls).toHaveLength(0);
    expect(fake.tenant.documentExtraction?.create).not.toHaveBeenCalled();
  });

  it('refuses a document type AI does not read yet', async () => {
    const { work } = setUp({}, 'np.bank_statement');
    const ai = gateway([]);
    const error = await failure(
      asOfficer(() =>
        extractDocument(work, { ai: ai.deps, storage: storage(), fieldKey: FIELD_KEY }, REQUEST),
      ),
    );
    expect(error.code).toBe('invalid_input');
  });

  it('answers ai_unavailable for a file type the model cannot read', async () => {
    const { work } = setUp({ format: 'heic' });
    const error = await failure(
      asOfficer(() =>
        extractDocument(
          work,
          { ai: gateway([]).deps, storage: storage(), fieldKey: FIELD_KEY },
          REQUEST,
        ),
      ),
    );
    expect(error.code).toBe('ai_unavailable');
  });

  it('refuses to send bytes that are not the file the upload check scanned', async () => {
    const { work } = setUp();
    const ai = gateway([passportAnswer()]);
    const error = await failure(
      asOfficer(() =>
        extractDocument(
          work,
          {
            ai: ai.deps,
            storage: storage(Buffer.from('%PDF-1.7 synthetic passpory', 'latin1')),
            fieldKey: FIELD_KEY,
          },
          REQUEST,
        ),
      ),
    );
    expect(error.code).toBe('internal');
    expect(ai.calls).toHaveLength(0);
  });

  it('rejects an answer that leaves out a field of the type, and saves nothing', async () => {
    const { fake, work } = setUp();
    const answer = passportAnswer();
    const ai = gateway([{ ...answer, fields: answer.fields.slice(1) }]);
    const error = await failure(
      asOfficer(() =>
        extractDocument(work, { ai: ai.deps, storage: storage(), fieldKey: FIELD_KEY }, REQUEST),
      ),
    );
    expect(error.code).toBe('ai_output_rejected');
    expect(fake.tenant.documentExtraction?.create).not.toHaveBeenCalled();
  });

  it('rejects an answer that points at a page the file does not have', async () => {
    const { work } = setUp();
    const answer = passportAnswer();
    const ai = gateway([
      {
        ...answer,
        fields: answer.fields.map((entry) => (entry.page === 1 ? { ...entry, page: 3 } : entry)),
      },
    ]);
    const error = await failure(
      asOfficer(() =>
        extractDocument(work, { ai: ai.deps, storage: storage(), fieldKey: FIELD_KEY }, REQUEST),
      ),
    );
    expect(error.code).toBe('ai_output_rejected');
  });

  it('answers not_found for a document that is not the student’s current file', async () => {
    const { fake, work } = setUp();
    fake.tenant.document?.findFirst?.mockResolvedValue(null);
    const error = await failure(
      asOfficer(() =>
        extractDocument(
          work,
          { ai: gateway([]).deps, storage: storage(), fieldKey: FIELD_KEY },
          REQUEST,
        ),
      ),
    );
    expect(error.code).toBe('not_found');
  });
});

function nameReading(
  documentType: string,
  key: string,
  value: string,
  script: 'latin' | 'devanagari',
) {
  return {
    extractionId: 'c'.repeat(24),
    documentId: documentType === 'np.passport' ? '1'.repeat(24) : '2'.repeat(24),
    checklistItemId: ITEM,
    documentType,
    readability: 'readable',
    instructionsFound: false,
    fields:
      key === 'given_names'
        ? [
            { key: 'given_names', status: 'read', confidence: 'high' },
            { key: 'surname', status: 'read', confidence: 'high' },
          ]
        : [{ key, status: 'read', confidence: 'high' }],
    values:
      key === 'given_names'
        ? [
            { key: 'given_names', valueAsWritten: 'SYNTHETIC STUDENT', script, date: null },
            { key: 'surname', valueAsWritten: value, script, date: null },
          ]
        : [{ key, valueAsWritten: value, script, date: null }],
  } as ReadingForCheck;
}

describe('modelNameComparer', () => {
  const pairs = checkConsistency([
    nameReading('np.passport', 'given_names', 'ZERO', 'latin'),
    nameReading('np.citizenship', 'full_name_devanagari', 'सिन्थेटिक स्टुडेन्ट जिरो', 'devanagari'),
  ]).crossScriptPairs;

  it('asks about one student and maps each answer to its pair, with the run', async () => {
    const consent = vi.fn().mockResolvedValue(true);
    const ai = gateway(
      [
        {
          inputUsable: true,
          instructionsFound: false,
          comparisons: [{ pairId: 'p1', relation: 'same_name' }],
        },
      ],
      { hasAiConsent: consent },
    );
    const answers = await asOfficer(() => modelNameComparer(ai.deps, RECORD)(pairs));
    expect(consent).toHaveBeenCalledWith({
      orgId: ORG,
      studentId: RECORD,
      purposeId: 'document.consistency',
    });
    expect([...answers.values()]).toEqual([{ relation: 'same_name', aiRunId: 'a'.repeat(24) }]);
    expect(ai.calls[0]?.userMessage).toContain('सिन्थेटिक स्टुडेन्ट जिरो');
  });

  it('leaves pairs for a person when the model says the input is not names', async () => {
    const ai = gateway([{ inputUsable: false, instructionsFound: false, comparisons: [] }]);
    const answers = await asOfficer(() => modelNameComparer(ai.deps, RECORD)(pairs));
    expect(answers.size).toBe(0);
  });
});

describe('the document types AI reads', () => {
  it('are all document types of the Nepal pack', () => {
    const packTypes = new URL('../../../../../packs/np/document-types.json', import.meta.url);
    const codes = (JSON.parse(readFileSync(packTypes, 'utf8')) as { code: string }[]).map(
      (type) => type.code,
    );
    for (const documentType of READABLE_DOCUMENT_TYPES) expect(codes).toContain(documentType);
  });
});
