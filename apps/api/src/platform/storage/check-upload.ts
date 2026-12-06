import { createHash, type Hash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Logger } from 'pino';
import type { Scanner } from './clamav';
import {
  assertKeyInFolder,
  type ClassifiedFileRef,
  type DocumentStorage,
  type StoredFileDescription,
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

/**
 * What the caller saves on the document record for a clean file: its new key,
 * what the store knows about it, and the SHA-256 of the bytes the scanner saw,
 * so a file approved on Monday is provably the file sent on Tuesday.
 */
export interface ReleasedFile {
  storageKey: string;
  kind: StoredFileDescription['kind'];
  bytes: number;
  format: string;
  pages: number | undefined;
  sha256: string;
}

export type UploadCheckOutcome =
  | (Extract<UploadCheckResult, { status: 'clean' }> & ReleasedFile)
  | Extract<UploadCheckResult, { status: 'rejected' }>;

const UNREADABLE: UploadCheckOutcome = { status: 'rejected', reason: 'unreadable' };

const HASH_ALGORITHM = 'sha256';

/**
 * Passes a stream through unchanged, keeping its first bytes for the type
 * check, counting every byte, so the scan can be tied to the stored size, and
 * hashing them, so the record names exactly the bytes that were scanned.
 */
class StreamWitness {
  private recorded = Buffer.alloc(0);
  private counted = 0;
  private readonly hash: Hash = createHash(HASH_ALGORITHM);

  constructor(private readonly prefixLength: number) {}

  get prefix(): Uint8Array {
    return this.recorded;
  }

  get streamedBytes(): number {
    return this.counted;
  }

  /** The hex digest of every byte passed. Read once, after the stream ends. */
  digest(): string {
    return this.hash.digest('hex');
  }

  async *pass(source: Readable): AsyncIterable<Uint8Array> {
    for await (const chunk of source) {
      if (!(chunk instanceof Uint8Array))
        throw new TypeError('The stored file is not a byte stream');
      this.counted += chunk.length;
      this.hash.update(chunk);
      if (this.recorded.length < this.prefixLength) {
        const needed = this.prefixLength - this.recorded.length;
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
  const witness = new StreamWitness(SNIFF_BYTES);
  const verdict = await deps.scan(witness.pass(stream)).finally(() => stream.destroy());

  switch (verdict.verdict) {
    case 'infected':
      return reject(classified, 'malware', deps, { signature: verdict.signature });
    case 'failed':
      if (verdict.problem === 'too_large') return reject(classified, 'size', deps);
      return leaveInQuarantine(file, verdict.problem, deps);
    case 'clean':
      break;
  }

  // A clean verdict covers only the bytes clamd saw. If they are not the whole
  // stored file, the verdict says nothing about the rest.
  if (witness.streamedBytes !== description.bytes) {
    return leaveInQuarantine(file, 'size_mismatch', deps);
  }

  const contentProblem = judgeContent(witness.prefix, description.format);
  if (contentProblem) return reject(classified, contentProblem, deps);

  const sha256 = witness.digest();
  const releasedKey = await deps.storage.release(classified);
  deps.logger.info({ storageKey: file.storageKey, releasedKey }, 'upload clean and released');
  return {
    status: 'clean',
    storageKey: releasedKey,
    kind: description.kind,
    bytes: description.bytes,
    format: description.format,
    pages: description.pages,
    sha256,
  };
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
 * @returns `clean` with the new key, the file's facts and its SHA-256, or `rejected` with the reason. Never throws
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
