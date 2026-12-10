import { randomBytes } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { currentContext, runWithContext } from '../../platform/context';
import type { TenantDb } from '../../platform/db/database';
import { JobError, systemActor } from '../../platform/jobs';
import { deriveFieldKey, sealField, type FieldKey } from '../../platform/field-encryption';
import { exportKeyFor } from '../../platform/storage/storage';
import { createFakeStorage, SYNTHETIC_PDF } from '../../test/fake-storage';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { buildOrganisationExport } from './export-archive';
import { EXPORT_EXCLUDED_MODELS, EXPORT_MODELS } from './export-manifest';

const REQUEST = '111111111111111111111111';
const STUDENT = '222222222222222222222222';
const DOCUMENT_CURRENT = '333333333333333333333333';
const DOCUMENT_OLD = '444444444444444444444444';
const NOW = new Date('2026-12-10T10:00:00Z');
const SEALED_VALUE = 'SYNTHETIC-SEALED-CIPHERTEXT';
const TOKEN_HASH = 'SYNTHETIC-INVITE-HASH';
const storageKey = exportKeyFor(ORG, REQUEST);

interface PageArgs {
  where?: { id?: { gt?: string } };
  take?: number;
  omit?: Record<string, true>;
}

/** Answers findMany as the database would: by ID order, after the cursor, without omitted fields. */
function rowsAsDatabase(rows: Record<string, unknown>[], orgsSeen: (string | undefined)[]) {
  return (args: PageArgs) => {
    orgsSeen.push(currentContext()?.actor?.orgId);
    const after = args.where?.id?.gt;
    const page = rows
      .filter((row) => after === undefined || String(row.id) > after)
      .slice(0, args.take)
      .map((row) =>
        Object.fromEntries(Object.entries(row).filter(([field]) => !args.omit?.[field])),
      );
    return Promise.resolve(page);
  };
}

const hexId = (index: number) => index.toString(16).padStart(24, '0');

function setUp() {
  const fake = flexibleFakeDatabase();
  const storage = createFakeStorage();
  const orgsSeen: (string | undefined)[] = [];
  fake.tenant.student?.findMany?.mockImplementation(
    rowsAsDatabase(
      [
        {
          id: STUDENT,
          orgId: ORG,
          fullName: SYNTHETIC.studentName,
          dateOfBirthSealed: SEALED_VALUE,
          passportNumberSealed: SEALED_VALUE,
          createdAt: NOW,
        },
      ],
      orgsSeen,
    ),
  );
  fake.tenant.membership?.findMany?.mockImplementation(
    rowsAsDatabase([{ id: hexId(1), orgId: ORG, inviteTokenHash: TOKEN_HASH }], orgsSeen),
  );
  fake.tenant.document?.findMany?.mockResolvedValue([
    {
      id: DOCUMENT_CURRENT,
      storageKey: `org/${ORG}/documents/file-current`,
      storedKind: 'image',
      format: 'pdf',
    },
    {
      id: DOCUMENT_OLD,
      storageKey: `org/${ORG}/documents/file-old`,
      storedKind: 'image',
      format: 'jpg',
    },
  ]);
  storage.put(`org/${ORG}/documents/file-current`);
  storage.put(`org/${ORG}/documents/file-old`, { bytes: Buffer.from('synthetic jpeg bytes') });
  return { fake, storage, orgsSeen };
}

function build(
  fake: ReturnType<typeof flexibleFakeDatabase>,
  storage: ReturnType<typeof createFakeStorage>,
  signal = new AbortController().signal,
  sealedValues?: { fieldKey: FieldKey },
) {
  return runWithContext({ requestId: 'job:test', actor: systemActor(ORG) }, () =>
    buildOrganisationExport({
      db: fake.tenant as unknown as TenantDb,
      storage: storage.storage,
      orgId: ORG,
      requestId: REQUEST,
      storageKey,
      generatedAt: NOW,
      signal,
      ...(sealedValues ? { sealedValues } : {}),
    }),
  );
}

function storedZip(storage: ReturnType<typeof createFakeStorage>): Record<string, Uint8Array> {
  const bytes = storage.exports.get(storageKey);
  if (!bytes) throw new Error('No export stored');
  return unzipSync(new Uint8Array(bytes));
}

describe('buildOrganisationExport', () => {
  it('stores one zip with a JSON file per exported record type, the documents and a manifest', async () => {
    const { fake, storage } = setUp();
    const summary = await build(fake, storage);
    const entries = Object.keys(storedZip(storage)).sort();
    expect(entries).toEqual(
      [
        ...EXPORT_MODELS.map((model) => `records/${model}.json`),
        `documents/${DOCUMENT_CURRENT}.pdf`,
        `documents/${DOCUMENT_OLD}.jpg`,
        'manifest.json',
      ].sort(),
    );
    expect(summary).toMatchObject({
      documentCount: 2,
      bytes: storage.exports.get(storageKey)?.length,
    });
  });

  it('writes each record as the database returned it, without the omitted fields', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    const students: unknown = JSON.parse(
      strFromU8(storedZip(storage)['records/Student.json'] ?? new Uint8Array()),
    );
    expect(students).toEqual([
      { id: STUDENT, orgId: ORG, fullName: SYNTHETIC.studentName, createdAt: NOW.toISOString() },
    ]);
    expect(fake.tenant.student?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ omit: { dateOfBirthSealed: true, passportNumberSealed: true } }),
    );
  });

  it('never writes a sealed value or a hash anywhere in the zip', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    const text = Object.values(storedZip(storage))
      .map((bytes) => strFromU8(bytes))
      .join('\n');
    expect(text).not.toContain(SEALED_VALUE);
    expect(text).not.toContain(TOKEN_HASH);
  });

  it('copies each released document file byte for byte', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    const zip = storedZip(storage);
    expect(Buffer.from(zip[`documents/${DOCUMENT_CURRENT}.pdf`] ?? [])).toEqual(SYNTHETIC_PDF);
    expect(strFromU8(zip[`documents/${DOCUMENT_OLD}.jpg`] ?? new Uint8Array())).toBe(
      'synthetic jpeg bytes',
    );
  });

  it('asks only for released documents, never quarantined or rejected ones', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    expect(fake.tenant.document?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: { in: ['current', 'superseded'] } } }),
    );
  });

  it('never reads an excluded record type', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    for (const model of Object.keys(EXPORT_EXCLUDED_MODELS)) {
      const delegate = model.charAt(0).toLowerCase() + model.slice(1);
      expect(fake.tenant[delegate]?.findMany, model).not.toHaveBeenCalled();
    }
  });

  it('reads every record inside the job’s organisation', async () => {
    const { fake, storage, orgsSeen } = setUp();
    await build(fake, storage);
    expect(orgsSeen.length).toBeGreaterThan(0);
    expect(new Set(orgsSeen)).toEqual(new Set([ORG]));
  });

  it('reads a large record type a page at a time and writes every row', async () => {
    const { fake, storage, orgsSeen } = setUp();
    const leads = Array.from({ length: 1201 }, (_value, index) => ({
      id: hexId(index + 10),
      orgId: ORG,
    }));
    fake.tenant.lead?.findMany?.mockImplementation(rowsAsDatabase(leads, orgsSeen));
    const summary = await build(fake, storage);
    const written: unknown = JSON.parse(
      strFromU8(storedZip(storage)['records/Lead.json'] ?? new Uint8Array()),
    );
    expect(written).toHaveLength(1201);
    expect(fake.tenant.lead?.findMany).toHaveBeenCalledTimes(3);
    expect(summary.recordCounts.Lead).toBe(1201);
  });

  it('writes an empty record type as an empty list', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    expect(
      JSON.parse(strFromU8(storedZip(storage)['records/Branch.json'] ?? new Uint8Array())),
    ).toEqual([]);
  });

  it('lists what was left out, and why, in the manifest', async () => {
    const { fake, storage } = setUp();
    await build(fake, storage);
    const manifest = JSON.parse(
      strFromU8(storedZip(storage)['manifest.json'] ?? new Uint8Array()),
    ) as Record<string, unknown>;
    expect(manifest).toMatchObject({
      organisationId: ORG,
      requestId: REQUEST,
      generatedAt: NOW.toISOString(),
      documents: { count: 2 },
    });
    expect(Object.keys(manifest.excludedRecordTypes as object)).toEqual(
      Object.keys(EXPORT_EXCLUDED_MODELS),
    );
    expect(manifest.excludedFields).toHaveProperty('Student.dateOfBirthSealed');
  });

  it('fails, retryably, when a document cannot be read, and stores nothing', async () => {
    const { fake, storage } = setUp();
    storage.files.delete(`org/${ORG}/documents/file-old`);
    const failure = await build(fake, storage).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(JobError);
    expect(failure).toMatchObject({ code: 'document_unreadable', retry: true });
    expect(storage.exports.size).toBe(0);
  });

  it('passes on a store failure, and stores nothing', async () => {
    const { fake, storage } = setUp();
    storage.exportFailure.failNextStore = true;
    await expect(build(fake, storage)).rejects.toThrow('storing the export failed');
    expect(storage.exports.size).toBe(0);
  });

  it('stops when the job loses its lease', async () => {
    const { fake, storage } = setUp();
    const controller = new AbortController();
    controller.abort();
    await expect(build(fake, storage, controller.signal)).rejects.toMatchObject({
      code: 'export_interrupted',
    });
    expect(storage.exports.size).toBe(0);
  });

  it('never reads a file outside the organisation’s documents folder, and lists it', async () => {
    const { fake, storage } = setUp();
    fake.tenant.document?.findMany?.mockResolvedValue([
      {
        id: DOCUMENT_CURRENT,
        storageKey: `org/${ORG}/quarantine/file-q`,
        storedKind: 'image',
        format: 'pdf',
      },
    ]);
    storage.put(`org/${ORG}/quarantine/file-q`);
    const read = vi.spyOn(storage.storage, 'openReadStream');
    const summary = await build(fake, storage);
    expect(read).not.toHaveBeenCalled();
    expect(summary.documentCount).toBe(0);
    const manifest = JSON.parse(
      strFromU8(storedZip(storage)['manifest.json'] ?? new Uint8Array()),
    ) as { documents: { notIncluded: string[] } };
    expect(manifest.documents.notIncluded).toEqual([DOCUMENT_CURRENT]);
  });
});

describe('sealed values in the export', () => {
  const key = deriveFieldKey(randomBytes(32));
  const OTHER_ORG = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const VISA_CASE = '555555555555555555555555';
  const OTHER_VISA_CASE = '666666666666666666666666';

  function withSealedRows() {
    const context = setUp();
    const seen: (string | undefined)[] = [];
    context.fake.tenant.student?.findMany?.mockImplementation(
      rowsAsDatabase(
        [
          {
            id: STUDENT,
            orgId: ORG,
            fullName: SYNTHETIC.studentName,
            dateOfBirthSealed: sealField(key, '2000-01-01', {
              orgId: ORG,
              model: 'Student',
              field: 'dateOfBirth',
            }),
            passportNumberSealed: sealField(key, SYNTHETIC.passportNumber, {
              orgId: ORG,
              model: 'Student',
              field: 'passportNumber',
            }),
          },
        ],
        seen,
      ),
    );
    context.fake.tenant.visaCase?.findMany?.mockImplementation(
      rowsAsDatabase(
        [
          {
            id: VISA_CASE,
            orgId: ORG,
            refusalSealed: sealField(key, JSON.stringify({ refusedOn: '2025-01-01' }), {
              orgId: ORG,
              model: 'VisaCase',
              field: 'refusal',
            }),
            healthExaminationSealed: null,
          },
          {
            // A value sealed for another organisation, as if copied in: it must not open here.
            id: OTHER_VISA_CASE,
            orgId: ORG,
            refusalSealed: sealField(key, JSON.stringify({ refusedOn: '2024-02-02' }), {
              orgId: OTHER_ORG,
              model: 'VisaCase',
              field: 'refusal',
            }),
            healthExaminationSealed: null,
          },
        ],
        seen,
      ),
    );
    return context;
  }

  it('writes no sealed file and opens nothing by default', async () => {
    const { fake, storage } = withSealedRows();
    await build(fake, storage);
    const zip = storedZip(storage);
    expect(Object.keys(zip).some((name) => name.startsWith('sealed/'))).toBe(false);
    const manifest = JSON.parse(strFromU8(zip['manifest.json'] ?? new Uint8Array())) as {
      sealedValues: { included: boolean };
    };
    expect(manifest.sealedValues.included).toBe(false);
    expect(JSON.stringify(Object.values(zip).map((bytes) => strFromU8(bytes)))).not.toContain(
      SYNTHETIC.passportNumber,
    );
  });

  it('writes each model’s opened values keyed by record ID when included', async () => {
    const { fake, storage } = withSealedRows();
    const summary = await build(fake, storage, new AbortController().signal, { fieldKey: key });
    const zip = storedZip(storage);
    const students = JSON.parse(
      strFromU8(zip['sealed/Student.json'] ?? new Uint8Array()),
    ) as unknown;
    expect(students).toEqual({
      [STUDENT]: { dateOfBirth: '2000-01-01', passportNumber: SYNTHETIC.passportNumber },
    });
    const visaCases = JSON.parse(
      strFromU8(zip['sealed/VisaCase.json'] ?? new Uint8Array()),
    ) as Record<string, unknown>;
    expect(visaCases).toEqual({ [VISA_CASE]: { refusal: { refusedOn: '2025-01-01' } } });
    expect(summary.unopenedSealedValues).toBe(1);
  });

  it('never opens a value sealed for another organisation, and lists it by ID', async () => {
    const { fake, storage } = withSealedRows();
    await build(fake, storage, new AbortController().signal, { fieldKey: key });
    const zip = storedZip(storage);
    const all = Object.values(zip)
      .map((bytes) => strFromU8(bytes))
      .join('');
    expect(all).not.toContain('2024-02-02');
    const manifest = JSON.parse(strFromU8(zip['manifest.json'] ?? new Uint8Array())) as {
      sealedValues: { included: boolean; notOpened: unknown[] };
    };
    expect(manifest.sealedValues).toMatchObject({
      included: true,
      notOpened: [{ model: 'VisaCase', id: OTHER_VISA_CASE, name: 'refusal' }],
    });
  });

  it('keeps sealed text out of the record files when included', async () => {
    const { fake, storage } = withSealedRows();
    await build(fake, storage, new AbortController().signal, { fieldKey: key });
    const records = strFromU8(storedZip(storage)['records/Student.json'] ?? new Uint8Array());
    expect(records).not.toContain('passportNumberSealed');
    expect(records).not.toContain(SYNTHETIC.passportNumber);
  });
});
