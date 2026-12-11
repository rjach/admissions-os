import { PassThrough, type Readable } from 'node:stream';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { ORGANISATION_EXPORT_SEALED_FOLDER } from '@aos/shared';
import type { TenantDb } from '../../platform/db/database';
import type { FieldKey } from '../../platform/field-encryption';
import { JobError } from '../../platform/jobs';
import {
  assertKeyInFolder,
  StorageKeyError,
  type DocumentStorage,
  type StoredFileKind,
} from '../../platform/storage/storage';
import {
  EXPORT_MODELS,
  excludedFieldReasons,
  excludedRecordTypeReasons,
  exclusionReason,
  omittedFieldsOf,
  recordFileName,
} from './export-manifest';
import {
  openSealedRow,
  SEALED_EXPORT_MODELS,
  sealedFileName,
  sealedSelectOf,
  type UnopenedValue,
} from './sealed-export';

/**
 * Builds an organisation's full export as one zip, streamed into storage:
 * one JSON file per record type and every released document file. Nothing is
 * held whole in memory: records are read a page at a time, documents a chunk
 * at a time, and writing waits whenever the upload falls behind.
 *
 * Every read goes through the tenant client the job was given, so it is
 * limited to the job's organisation and every row is checked on the way out.
 */

const RECORD_PAGE_SIZE = 500;
const DOCUMENT_PAGE_SIZE = 100;
const OUTPUT_HIGH_WATER_MARK = 1024 * 1024;
const DEFLATE_LEVEL = 6;
const GIBIBYTE = 1024 ** 3;
const MEBIBYTE = 1024 ** 2;
/**
 * fflate writes no ZIP64 records, so an archive must stay under 4 GiB and
 * 65,535 entries. The margins leave room for the central directory.
 */
export const MAX_EXPORT_BYTES = 4 * GIBIBYTE - 64 * MEBIBYTE;
export const MAX_EXPORT_ENTRIES = 65_000;
/** Released documents only: a file in quarantine is unchecked and never leaves it. */
const RELEASED_DOCUMENT_STATUSES = ['current', 'superseded'] as const;
const SAFE_FORMAT = /^[a-z0-9]{1,10}$/;
const MANIFEST_FILE = 'manifest.json';
const DOCUMENTS_FOLDER = 'documents';

const encoder = new TextEncoder();

/** What went into an export, written to `manifest.json` and returned to the job. */
export interface ExportSummary {
  bytes: number;
  recordCounts: Record<string, number>;
  documentCount: number;
  /** Sealed values the owner asked for that did not open. Zero when none were asked for. */
  unopenedSealedValues: number;
}

export interface ExportJob {
  /** The tenant client of the job's organisation. */
  db: TenantDb;
  storage: DocumentStorage;
  orgId: string;
  /** The organisation data request the export answers. */
  requestId: string;
  storageKey: string;
  generatedAt: Date;
  /** Aborted when the job loses its lease or the process stops. */
  signal: AbortSignal;
  /**
   * Set only when the owner included sealed values: they are opened with this
   * key into `sealed/<Model>.json`. Absent, nothing sealed is opened.
   */
  sealedValues?: { fieldKey: FieldKey };
}

interface RecordPageArgs {
  where: { id?: { gt: string } };
  orderBy: { id: 'asc' };
  take: number;
  omit?: Record<string, true>;
  select?: Record<string, true>;
}

interface RecordReader {
  findMany(args: RecordPageArgs): Promise<unknown[]>;
}

interface ReleasedDocument {
  id: string;
  storageKey: string;
  storedKind: StoredFileKind | null;
  format: string | null;
}

/** Stops the archive when the upload side has closed: nothing more can be stored. */
class ExportStreamClosedError extends Error {
  constructor() {
    super('The export stream closed before the archive was finished.');
    this.name = 'ExportStreamClosedError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasFindMany(value: unknown): value is RecordReader {
  return isRecord(value) && typeof value.findMany === 'function';
}

/**
 * The tenant client's model by name, such as `student` for `Student`. Only
 * names from EXPORT_MODELS reach here, and the client is the scoped one.
 *
 * @throws Error when the client has no such model: a manifest out of step with the schema
 */
function recordReaderFor(db: TenantDb, model: string): RecordReader {
  const delegate: unknown = Reflect.get(db, model.charAt(0).toLowerCase() + model.slice(1));
  if (!hasFindMany(delegate)) throw new Error(`The export cannot read the model ${model}.`);
  return delegate;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new JobError('export_interrupted', true);
}

/**
 * Writes zip entries one after another into an output stream, counting bytes
 * and entries against the ZIP limits, and waits whenever the output is full.
 */
class ArchiveWriter {
  private readonly zip: Zip;
  private written = 0;
  private entries = 0;

  constructor(private readonly output: PassThrough) {
    this.zip = new Zip((error, chunk, final) => {
      if (error) {
        output.destroy(error);
        return;
      }
      this.written += chunk.length;
      output.write(chunk);
      if (final) output.end();
    });
  }

  get bytes(): number {
    return this.written;
  }

  /**
   * Adds one entry and writes its content, chunk by chunk.
   *
   * @param name - Path inside the zip; IDs and model names only
   * @param compress - False for document files, which are already compressed
   * @param chunks - The content
   * @throws JobError export_too_large past the ZIP limits
   */
  async addEntry(
    name: string,
    compress: boolean,
    chunks: AsyncIterable<Uint8Array>,
  ): Promise<void> {
    this.entries += 1;
    if (this.entries > MAX_EXPORT_ENTRIES) throw tooLarge();
    const entry: ZipDeflate | ZipPassThrough = compress
      ? new ZipDeflate(name, { level: DEFLATE_LEVEL })
      : new ZipPassThrough(name);
    this.zip.add(entry);
    for await (const chunk of chunks) {
      entry.push(chunk);
      if (this.written > MAX_EXPORT_BYTES) throw tooLarge();
      await this.drained();
    }
    entry.push(new Uint8Array(0), true);
    await this.drained();
  }

  /** Writes the central directory and ends the output. */
  finish(): void {
    this.zip.end();
  }

  /** Stops writing and fails the output, so the upload ends without a file. */
  abort(error: unknown): void {
    this.zip.terminate();
    this.output.destroy(error instanceof Error ? error : new Error('The export was abandoned.'));
  }

  private assertOpen(): void {
    if (this.output.destroyed) throw new ExportStreamClosedError();
  }

  private async drained(): Promise<void> {
    this.assertOpen();
    if (!this.output.writableNeedDrain) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        this.output.off('drain', done);
        this.output.off('close', done);
        resolve();
      };
      this.output.once('drain', done);
      this.output.once('close', done);
    });
    this.assertOpen();
  }
}

function tooLarge(): JobError {
  return new JobError('export_too_large', false, { report: true });
}

async function* once(text: string): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield encoder.encode(text);
}

/** One model's rows as a JSON array, read and written a page at a time. */
async function* recordChunks(
  reader: RecordReader,
  model: string,
  signal: AbortSignal,
  counted: (rows: number) => void,
): AsyncIterable<Uint8Array> {
  const omit = omittedFieldsOf(model);
  const hasOmit = Object.keys(omit).length > 0;
  yield encoder.encode('[');
  let cursor: string | undefined;
  let first = true;
  for (;;) {
    throwIfAborted(signal);
    const rows = await reader.findMany({
      where: cursor ? { id: { gt: cursor } } : {},
      orderBy: { id: 'asc' },
      take: RECORD_PAGE_SIZE,
      ...(hasOmit ? { omit } : {}),
    });
    let page = '';
    for (const row of rows) {
      page += `${first ? '\n' : ',\n'}${JSON.stringify(row)}`;
      first = false;
    }
    if (page) yield encoder.encode(page);
    counted(rows.length);
    const last = rows.at(-1);
    const lastId = isRecord(last) ? last.id : undefined;
    if (rows.length < RECORD_PAGE_SIZE || typeof lastId !== 'string') break;
    cursor = lastId;
  }
  yield encoder.encode('\n]\n');
}

/** Released document files, a page of records at a time, oldest first. */
async function* releasedDocuments(
  db: TenantDb,
  signal: AbortSignal,
): AsyncIterable<ReleasedDocument> {
  let cursor: string | undefined;
  for (;;) {
    throwIfAborted(signal);
    const rows: ReleasedDocument[] = await db.document.findMany({
      where: {
        status: { in: [...RELEASED_DOCUMENT_STATUSES] },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: 'asc' },
      take: DOCUMENT_PAGE_SIZE,
      select: { id: true, storageKey: true, storedKind: true, format: true },
    });
    yield* rows;
    const last = rows.at(-1);
    if (rows.length < DOCUMENT_PAGE_SIZE || !last) return;
    cursor = last.id;
  }
}

function documentEntryName(document: ReleasedDocument): string {
  const format = (document.format ?? '').toLowerCase();
  return SAFE_FORMAT.test(format)
    ? `${DOCUMENTS_FOLDER}/${document.id}.${format}`
    : `${DOCUMENTS_FOLDER}/${document.id}`;
}

/**
 * Opens a released file. A file that cannot be read fails the export rather
 * than leaving it out silently; the job retries, then reports.
 */
async function openDocument(
  job: ExportJob,
  document: ReleasedDocument & { storedKind: StoredFileKind },
): Promise<Readable> {
  try {
    return await job.storage.openReadStream({
      orgId: job.orgId,
      storageKey: document.storageKey,
      kind: document.storedKind,
      format: document.format ?? '',
    });
  } catch {
    // The cause is dropped: a storage error can carry a signed URL.
    throw new JobError('document_unreadable', true, { report: true });
  }
}

/** Readable chunks as bytes; Node streams give Buffers, which are Uint8Arrays. */
async function* bytesOf(stream: Readable): AsyncIterable<Uint8Array> {
  for await (const chunk of stream) {
    yield typeof chunk === 'string' ? encoder.encode(chunk) : (chunk as Uint8Array);
  }
}

async function writeRecords(
  writer: ArchiveWriter,
  job: ExportJob,
  recordCounts: Record<string, number>,
): Promise<void> {
  for (const model of EXPORT_MODELS) {
    recordCounts[model] = 0;
    const reader = recordReaderFor(job.db, model);
    await writer.addEntry(
      recordFileName(model),
      true,
      recordChunks(reader, model, job.signal, (rows) => {
        recordCounts[model] = (recordCounts[model] ?? 0) + rows;
      }),
    );
  }
}

/**
 * One model's sealed values in clear, as a JSON object keyed by record ID, read
 * a page at a time. Rows with no sealed value are left out.
 */
async function* sealedValueChunks(
  reader: RecordReader,
  model: string,
  job: ExportJob & { sealedValues: { fieldKey: FieldKey } },
  unopened: UnopenedValue[],
): AsyncIterable<Uint8Array> {
  const select = sealedSelectOf(model);
  yield encoder.encode('{');
  let cursor: string | undefined;
  let first = true;
  for (;;) {
    throwIfAborted(job.signal);
    const rows = await reader.findMany({
      where: cursor ? { id: { gt: cursor } } : {},
      orderBy: { id: 'asc' },
      take: RECORD_PAGE_SIZE,
      select,
    });
    let page = '';
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const opened = openSealedRow(job.sealedValues.fieldKey, job.orgId, model, row, unopened);
      if (!opened) continue;
      page += `${first ? '\n' : ',\n'}${JSON.stringify(String(row.id))}: ${JSON.stringify(opened)}`;
      first = false;
    }
    if (page) yield encoder.encode(page);
    const last = rows.at(-1);
    const lastId = isRecord(last) ? last.id : undefined;
    if (rows.length < RECORD_PAGE_SIZE || typeof lastId !== 'string') break;
    cursor = lastId;
  }
  yield encoder.encode('\n}\n');
}

async function writeSealedValues(
  writer: ArchiveWriter,
  job: ExportJob,
  unopened: UnopenedValue[],
): Promise<void> {
  const { sealedValues } = job;
  if (!sealedValues) return;
  for (const model of SEALED_EXPORT_MODELS) {
    const reader = recordReaderFor(job.db, model);
    await writer.addEntry(
      sealedFileName(model),
      true,
      sealedValueChunks(reader, model, { ...job, sealedValues }, unopened),
    );
  }
}

/** Whether a key is a released document of this organisation. Anything else is never read. */
function isReleasedKey(storageKey: string, orgId: string): boolean {
  try {
    assertKeyInFolder(storageKey, orgId, DOCUMENTS_FOLDER);
    return true;
  } catch (error) {
    if (error instanceof StorageKeyError) return false;
    throw error;
  }
}

async function writeDocuments(
  writer: ArchiveWriter,
  job: ExportJob,
  skipped: string[],
): Promise<number> {
  let count = 0;
  for await (const document of releasedDocuments(job.db, job.signal)) {
    const { storedKind } = document;
    // A row marked released whose file is not in the documents folder, or that has no stored
    // kind to read it by, is left out and listed in the manifest: fail closed, never read it.
    if (!storedKind || !isReleasedKey(document.storageKey, job.orgId)) {
      skipped.push(document.id);
      continue;
    }
    const stream = await openDocument(job, { ...document, storedKind });
    await writer.addEntry(documentEntryName(document), false, bytesOf(stream));
    count += 1;
  }
  return count;
}

function sealedManifest(job: ExportJob, unopened: UnopenedValue[]) {
  if (!job.sealedValues) {
    return {
      included: false,
      note: 'Sealed values were not included. They are listed under excludedFields.',
    };
  }
  return {
    included: true,
    folder: `${ORGANISATION_EXPORT_SEALED_FOLDER}/`,
    note: 'Sealed values in clear, one file per record type, keyed by record ID. The owner asked for them. Keep this file as you would a passport.',
    notOpened: unopened,
  };
}

function manifestText(
  job: ExportJob,
  recordCounts: Record<string, number>,
  documentCount: number,
  skippedDocumentIds: string[],
  unopened: UnopenedValue[],
): string {
  return `${JSON.stringify(
    {
      organisationId: job.orgId,
      requestId: job.requestId,
      generatedAt: job.generatedAt.toISOString(),
      records: recordCounts,
      documents: {
        count: documentCount,
        folder: `${DOCUMENTS_FOLDER}/`,
        note: `Released document files only, named by document ID. ${exclusionReason('unchecked_files')}`,
        notIncluded: skippedDocumentIds,
      },
      sealedValues: sealedManifest(job, unopened),
      excludedRecordTypes: excludedRecordTypeReasons(),
      excludedFields: excludedFieldReasons(),
    },
    null,
    2,
  )}\n`;
}

/** Writes every entry, then the manifest, then ends the archive. */
async function writeArchive(
  writer: ArchiveWriter,
  job: ExportJob,
): Promise<Omit<ExportSummary, 'bytes'>> {
  const recordCounts: Record<string, number> = {};
  const skippedDocumentIds: string[] = [];
  const unopened: UnopenedValue[] = [];
  await writeRecords(writer, job, recordCounts);
  await writeSealedValues(writer, job, unopened);
  const documentCount = await writeDocuments(writer, job, skippedDocumentIds);
  await writer.addEntry(
    MANIFEST_FILE,
    true,
    once(manifestText(job, recordCounts, documentCount, skippedDocumentIds, unopened)),
  );
  writer.finish();
  return { recordCounts, documentCount, unopenedSealedValues: unopened.length };
}

/**
 * Builds the zip and stores it under `job.storageKey`.
 *
 * @param job - The tenant client, storage, keys and the job's abort signal
 * @returns The stored size and what went in
 * @throws JobError export_too_large, document_unreadable or export_interrupted; or the store's error
 */
export async function buildOrganisationExport(job: ExportJob): Promise<ExportSummary> {
  const output = new PassThrough({ highWaterMark: OUTPUT_HIGH_WATER_MARK });
  const writer = new ArchiveWriter(output);
  // Settled, never rejected, so a store failure while writing is read once, below.
  const stored = job.storage
    .storeExport({ orgId: job.orgId, storageKey: job.storageKey, body: output })
    .then(
      (result) => ({ ok: true as const, bytes: result.bytes }),
      (error: unknown) => ({ ok: false as const, error }),
    );

  let contents: Omit<ExportSummary, 'bytes'>;
  try {
    contents = await writeArchive(writer, job);
  } catch (error) {
    writer.abort(error);
    const settled = await stored;
    // When the upload failed first, its error is the cause; the writer only saw a closed stream.
    if (error instanceof ExportStreamClosedError && !settled.ok) throw settled.error;
    throw error;
  }
  const settled = await stored;
  if (!settled.ok) throw settled.error;
  return { bytes: settled.bytes, ...contents };
}
