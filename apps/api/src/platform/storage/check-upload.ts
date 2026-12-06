import type { Readable } from 'node:stream';
import type { Logger } from 'pino';
import type { Scanner } from './clamav';
import {
  assertKeyInFolder,
  type ClassifiedFileRef,
  type DocumentStorage,
  type StoredFileRef,
} from './storage';
import {
  judgeContent,
  judgeStoredFacts,
  SNIFF_BYTES,
  type RejectionReason,
  type UploadCheckResult,
} from './upload-check';

export interface UploadCheckDependencies {
  storage: Pick<DocumentStorage, 'describe' | 'openReadStream' | 'release' | 'remove'>;
  scan: Scanner;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

/** A clean file carries its new key, which the caller saves on the document record. */
export type UploadCheckOutcome =
  | (Extract<UploadCheckResult, { status: 'clean' }> & { storageKey: string })
  | Extract<UploadCheckResult, { status: 'rejected' }>;

const UNREADABLE: UploadCheckOutcome = { status: 'rejected', reason: 'unreadable' };

/** Passes a stream through unchanged and keeps its first bytes for the type check. */
class PrefixRecorder {
  private recorded = Buffer.alloc(0);

  constructor(private readonly length: number) {}

  get prefix(): Uint8Array {
    return this.recorded;
  }

  async *pass(source: Readable): AsyncIterable<Uint8Array> {
    for await (const chunk of source) {
      if (!(chunk instanceof Uint8Array))
        throw new TypeError('The stored file is not a byte stream');
      if (this.recorded.length < this.length) {
        const needed = this.length - this.recorded.length;
        this.recorded = Buffer.concat([this.recorded, chunk.subarray(0, needed)]);
      }
      yield chunk;
    }
  }
}

async function reject(
  file: ClassifiedFileRef,
  reason: Exclude<RejectionReason, 'unreadable'>,
  deps: UploadCheckDependencies,
  detail: Record<string, string> = {},
): Promise<UploadCheckOutcome> {
  await deps.storage.remove(file);
  deps.logger.warn(
    { storageKey: file.storageKey, reason, ...detail },
    'upload rejected and removed',
  );
  return { status: 'rejected', reason };
}

function leaveInQuarantine(
  file: StoredFileRef,
  problem: string,
  deps: UploadCheckDependencies,
): UploadCheckOutcome {
  deps.logger.warn(
    { storageKey: file.storageKey, problem },
    'upload not checked: left in quarantine',
  );
  return UNREADABLE;
}

async function runCheck(
  file: StoredFileRef,
  deps: UploadCheckDependencies,
): Promise<UploadCheckOutcome> {
  const description = await deps.storage.describe(file);
  const classified: ClassifiedFileRef = { ...file, kind: description.kind };

  const factsProblem = judgeStoredFacts(description);
  if (factsProblem === 'unreadable') return leaveInQuarantine(file, 'facts_incomplete', deps);
  if (factsProblem) return reject(classified, factsProblem, deps);

  const stream = await deps.storage.openReadStream({ ...classified, format: description.format });
  const recorder = new PrefixRecorder(SNIFF_BYTES);
  const verdict = await deps.scan(recorder.pass(stream)).finally(() => stream.destroy());

  switch (verdict.verdict) {
    case 'infected':
      return reject(classified, 'malware', deps, { signature: verdict.signature });
    case 'failed':
      if (verdict.problem === 'too_large') return reject(classified, 'size', deps);
      return leaveInQuarantine(file, verdict.problem, deps);
    case 'clean':
      break;
  }

  const contentProblem = judgeContent(recorder.prefix, description.format);
  if (contentProblem) return reject(classified, contentProblem, deps);

  const releasedKey = await deps.storage.release(classified);
  deps.logger.info({ storageKey: file.storageKey, releasedKey }, 'upload clean and released');
  return { status: 'clean', storageKey: releasedKey };
}

/**
 * Checks one quarantined upload and acts on the result: a clean file is moved
 * to the documents folder, a rejected one is deleted.
 *
 * Fails closed. Any error, or a scan that could not finish, gives `unreadable`
 * and leaves the file in quarantine, where nothing can use it.
 *
 * @param file - The organisation (from the session or job actor) and the quarantine key
 * @param deps - Storage, scanner and logger
 * @returns `clean` with the new key, or `rejected` with the reason. Never throws
 */
export async function checkUpload(
  file: StoredFileRef,
  deps: UploadCheckDependencies,
): Promise<UploadCheckOutcome> {
  // Only a quarantine key may enter: a rejection deletes the file, and a
  // released document must never be deleted here.
  try {
    assertKeyInFolder(file.storageKey, file.orgId, 'quarantine');
  } catch {
    return leaveInQuarantine(file, 'not_a_quarantine_key', deps);
  }
  try {
    return await runCheck(file, deps);
  } catch (error) {
    // Only the error's class is logged: a vendor message is not ours to vouch for.
    const errorName = error instanceof Error ? error.name : 'unknown';
    deps.logger.error(
      { storageKey: file.storageKey, problem: 'check_failed', errorName },
      'upload check failed: left in quarantine',
    );
    return UNREADABLE;
  }
}
