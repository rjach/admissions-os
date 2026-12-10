import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';

/**
 * File storage, described without naming a vendor.
 *
 * This is an interface with one implementation, which the code standards
 * normally forbid. It is deliberate here: where student documents are stored
 * is a decision the research disputes (docs/decisions, ADR-0013), and this
 * keeps a move to another store down to one new file.
 *
 * Files never pass through this server. The browser uploads straight to the
 * store with a signed ticket, and downloads with a short-lived link.
 */

export const MAX_DOWNLOAD_LINK_SECONDS = 300;
const ORG_PREFIX = 'org';
const QUARANTINE_FOLDER = 'quarantine';
const DOCUMENTS_FOLDER = 'documents';
/** The organisation's full exports, written by the export job. Deleted 7 days after they are ready. */
const EXPORTS_FOLDER = 'exports';
/** Organisation IDs are MongoDB ObjectIds, as Prisma returns them. */
const ORG_ID_PATTERN = /^[0-9a-f]{24}$/;
/** File IDs are UUIDs from `newQuarantineKey`; the pattern also refuses `.` and `..`. */
const FILE_ID_PATTERN = /^[0-9A-Za-z][0-9A-Za-z-]*$/;

/**
 * Where a file sits: in quarantine until checked, in documents once released,
 * or in exports for an organisation's own full export.
 */
export type StorageFolder =
  typeof QUARANTINE_FOLDER | typeof DOCUMENTS_FOLDER | typeof EXPORTS_FOLDER;

export const STORED_FILE_KINDS = ['image', 'raw', 'video'] as const;
/** How the store classified a file when it arrived. Every later call on the file needs it. */
export type StoredFileKind = (typeof STORED_FILE_KINDS)[number];

/** A file in the store, named by the organisation that owns it. */
export interface StoredFileRef {
  orgId: string;
  storageKey: string;
}

export interface ClassifiedFileRef extends StoredFileRef {
  kind: StoredFileKind;
}

/** What the store knows about a file without reading it. */
export interface StoredFileDescription {
  kind: StoredFileKind;
  bytes: number;
  /** The format the store detected, such as `pdf` or `jpg`. Empty when it detected none. */
  format: string;
  /** Present for multi-page files. */
  pages?: number;
}

export interface UploadTicket {
  /** Where the browser sends the file. */
  uploadUrl: string;
  /** Signed form fields to send with it. The signature covers them, so the browser cannot change them. */
  fields: Record<string, string>;
  /** The key to save on the document record. */
  storageKey: string;
}

export interface DocumentStorage {
  /** A one-time permission for the browser to upload one file into the organisation's quarantine. */
  createUploadTicket(orgId: string): UploadTicket;
  /**
   * A link that downloads one released document and stops working after
   * `ttlSeconds`. Quarantined files have no link: they are unchecked.
   * Call only after the database has confirmed the caller may see the document.
   */
  createDownloadUrl(input: {
    orgId: string;
    storageKey: string;
    kind: StoredFileKind;
    ttlSeconds: number;
  }): string;
  /** Size, format and page count from the store's records. Reads none of the file. */
  describe(file: StoredFileRef): Promise<StoredFileDescription>;
  /**
   * The stored bytes, as a stream, for the upload check. Fetched through a
   * short-lived link made on the server; the link is never logged or returned.
   */
  openReadStream(file: ClassifiedFileRef & { format: string }): Promise<Readable>;
  /**
   * Moves a checked file from quarantine to the documents folder, still
   * readable only with a signature.
   *
   * @returns The file's new key
   */
  release(file: ClassifiedFileRef): Promise<string>;
  /**
   * Deletes a file still in quarantine. Deleting one that is already gone
   * succeeds. Released documents are deleted only by the retention service.
   */
  remove(file: ClassifiedFileRef): Promise<void>;
  /**
   * Stores an organisation's full export from a stream, under an
   * `org/{orgId}/exports/{id}` key, readable only with a signature. Storing
   * again under the same key replaces the file (a retried export job).
   *
   * @returns The stored size in bytes
   */
  storeExport(input: { orgId: string; storageKey: string; body: Readable }): Promise<{
    bytes: number;
  }>;
  /**
   * A link that downloads one export and stops working after `ttlSeconds`.
   * Call only after the database has confirmed the export is ready and the
   * caller may download it.
   */
  createExportDownloadUrl(input: { orgId: string; storageKey: string; ttlSeconds: number }): string;
  /** Deletes an export file. Deleting one that is already gone succeeds. Only export keys. */
  removeExport(file: StoredFileRef): Promise<void>;
}

export class StorageKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageKeyError';
  }
}

/**
 * Builds the key for a new upload. It contains only IDs: never a person's
 * name or a document number, because keys appear in URLs and vendor logs.
 */
export function newQuarantineKey(orgId: string): string {
  return `${ORG_PREFIX}/${orgId}/${QUARANTINE_FOLDER}/${randomUUID()}`;
}

/**
 * Refuses a key outside the organisation's own folder.
 *
 * @throws StorageKeyError when the organisation ID is not an ID, the key belongs to another organisation, or it tries to climb out of the folder
 */
export function assertKeyBelongsToOrg(storageKey: string, orgId: string): void {
  // An empty or malformed organisation would turn the prefix check into a
  // check against a prefix that other keys can share.
  if (!ORG_ID_PATTERN.test(orgId)) {
    throw new StorageKeyError('The organisation ID is not valid.');
  }
  const expectedPrefix = `${ORG_PREFIX}/${orgId}/`;
  const climbsOut = storageKey.split('/').includes('..');
  if (!storageKey.startsWith(expectedPrefix) || climbsOut) {
    throw new StorageKeyError('The file does not belong to this organisation.');
  }
}

/**
 * Accepts exactly `org/{orgId}/{folder}/{fileId}` and nothing else.
 *
 * @throws StorageKeyError when the key is another organisation's, in another folder, or not that shape
 */
export function assertKeyInFolder(storageKey: string, orgId: string, folder: StorageFolder): void {
  assertKeyBelongsToOrg(storageKey, orgId);
  const [prefix, keyOrgId, keyFolder, fileId, ...rest] = storageKey.split('/');
  const matches =
    prefix === ORG_PREFIX &&
    keyOrgId === orgId &&
    keyFolder === folder &&
    fileId !== undefined &&
    FILE_ID_PATTERN.test(fileId) &&
    rest.length === 0;
  if (!matches) {
    throw new StorageKeyError(`The file is not in the ${folder} folder.`);
  }
}

/**
 * The key a quarantined file gets once it passes its check: same organisation,
 * same ID, documents folder.
 *
 * @throws StorageKeyError when the key is not a quarantine key of that organisation
 */
export function releasedKeyFor(storageKey: string, orgId: string): string {
  assertKeyInFolder(storageKey, orgId, QUARANTINE_FOLDER);
  const fileId = storageKey.split('/').at(-1) ?? '';
  return `${ORG_PREFIX}/${orgId}/${DOCUMENTS_FOLDER}/${fileId}`;
}

/**
 * The key of an organisation's export file: `org/{orgId}/exports/{exportId}`,
 * IDs only.
 *
 * @param orgId - The organisation
 * @param exportId - The export request's ID
 * @throws StorageKeyError when either is not an ID
 */
export function exportKeyFor(orgId: string, exportId: string): string {
  const storageKey = `${ORG_PREFIX}/${orgId}/${EXPORTS_FOLDER}/${exportId}`;
  assertKeyInFolder(storageKey, orgId, EXPORTS_FOLDER);
  return storageKey;
}

/** @throws StorageKeyError when a link would live longer than the allowed maximum */
export function assertShortLived(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > MAX_DOWNLOAD_LINK_SECONDS) {
    throw new StorageKeyError(
      `A download link must last between 1 and ${String(MAX_DOWNLOAD_LINK_SECONDS)} seconds.`,
    );
  }
}
