import type { UploadOutcome } from './upload-polling';

/*
  Sends a file straight from the browser to document storage, with the signed
  ticket the API issued. The file never passes through our API
  (docs/08-security-soc2.md, files). This is the one place the web app talks
  to a host other than its own API, and the one place it uses XMLHttpRequest:
  fetch cannot report upload progress, and on a slow connection a person
  needs to see that a 5 MB scan is moving.
*/

/** What the API's upload-ticket call returns. */
export interface StorageTicket {
  documentId: string;
  uploadUrl: string;
  fields: Record<string, string>;
}

/**
 * Why the file did not reach storage. Never carries the store's own answer. `unreadable` is the store refusing
 * this file's content (a 400): sending the same file again cannot help, so the person is told to make a new copy.
 */
export type StorageUploadFailure = 'network' | 'unreadable' | 'refused' | 'aborted';

export class StorageUploadError extends Error {
  readonly failure: StorageUploadFailure;

  constructor(failure: StorageUploadFailure) {
    super(`The file did not reach storage: ${failure}`);
    this.name = 'StorageUploadError';
    this.failure = failure;
  }
}

const PERCENT = 100;
const FIRST_FAILED_STATUS = 300;
const UNREADABLE_FILE_STATUS = 400;

/** The storage host's status as a failure, or undefined when the file arrived. */
function storageFailureOf(status: number): StorageUploadFailure | undefined {
  if (status < FIRST_FAILED_STATUS) return undefined;
  return status === UNREADABLE_FILE_STATUS ? 'unreadable' : 'refused';
}

/**
 * Posts the file and the signed fields to the storage host.
 *
 * @param ticket - From the API, used once and dropped
 * @param file - The file the person chose
 * @param onProgress - Called with 0 to 100 as bytes leave the browser
 * @param signal - Aborts the upload when the person cancels or leaves
 * @throws StorageUploadError when the store refuses, the network fails, or the upload is aborted
 */
export function sendToStorage(
  ticket: StorageTicket,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new StorageUploadError('aborted'));
      return;
    }
    const form = new FormData();
    // The signature covers these fields: they are sent exactly as issued.
    for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
    form.append('file', file);

    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const settle = (failure?: StorageUploadFailure) => {
      signal?.removeEventListener('abort', abort);
      if (failure) reject(new StorageUploadError(failure));
      else resolve();
    };

    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * PERCENT));
    });
    request.addEventListener('load', () => settle(storageFailureOf(request.status)));
    request.addEventListener('error', () => settle('network'));
    request.addEventListener('timeout', () => settle('network'));
    request.addEventListener('abort', () => settle('aborted'));
    request.open('POST', ticket.uploadUrl);
    // No cookies or credentials go to the storage host: the ticket is the only permission.
    request.withCredentials = false;
    request.send(form);
  });
}

export interface UploadSteps {
  /** Asks the API for a ticket for this item or agreement. */
  requestTicket: () => Promise<StorageTicket>;
  /** Tells the API the file arrived, so it runs the upload check. */
  complete: (documentId: string) => Promise<UploadOutcome>;
  /** Defaults to sendToStorage; tests pass a fake. */
  send?: typeof sendToStorage;
}

/**
 * The whole upload: ticket, file to storage with progress, then the check.
 *
 * @returns What the check found: clean, rejected with a reason, or pending
 * @throws ApiError from the ticket or the check; StorageUploadError from the transfer
 */
export async function uploadDocument(
  steps: UploadSteps,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UploadOutcome> {
  const ticket = await steps.requestTicket();
  await (steps.send ?? sendToStorage)(ticket, file, onProgress, signal);
  return steps.complete(ticket.documentId);
}
