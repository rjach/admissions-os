import { randomUUID } from 'node:crypto';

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

export type StoredFileKind = 'image' | 'raw';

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
   * A link that downloads one file and stops working after `ttlSeconds`.
   * Call only after the database has confirmed the caller may see the document.
   */
  createDownloadUrl(input: {
    orgId: string;
    storageKey: string;
    kind: StoredFileKind;
    ttlSeconds: number;
  }): string;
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
 * @throws StorageKeyError when the key belongs to another organisation or tries to climb out of the folder
 */
export function assertKeyBelongsToOrg(storageKey: string, orgId: string): void {
  const expectedPrefix = `${ORG_PREFIX}/${orgId}/`;
  const climbsOut = storageKey.split('/').includes('..');
  if (!storageKey.startsWith(expectedPrefix) || climbsOut) {
    throw new StorageKeyError('The file does not belong to this organisation.');
  }
}

/** @throws StorageKeyError when a link would live longer than the allowed maximum */
export function assertShortLived(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > MAX_DOWNLOAD_LINK_SECONDS) {
    throw new StorageKeyError(
      `A download link must last between 1 and ${String(MAX_DOWNLOAD_LINK_SECONDS)} seconds.`,
    );
  }
}
