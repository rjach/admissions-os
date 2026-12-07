/*
  The upload check runs as a background job on the API. These helpers ask for
  its outcome until it settles, for student documents and compliance files
  alike.
*/

/** How often to ask whether the upload check has finished, and for how long. */
export const UPLOAD_CHECK_POLL_MS = 2000;
const UPLOAD_CHECK_WAIT_MS = 60_000;

/** What every upload check answers. Rejection reasons are those of the upload check. */
export interface UploadOutcome {
  documentId: string;
  outcome: 'clean' | 'rejected' | 'pending' | 'failed';
  rejectionReason: 'type' | 'size' | 'pages' | 'malware' | null;
}

function cancelled(): DOMException {
  return new DOMException('Stopped waiting for the upload check', 'AbortError');
}

function pause(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelled());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, milliseconds);
    function stop() {
      clearTimeout(timer);
      reject(cancelled());
    }
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/**
 * Asks for the check's outcome until it is no longer pending, or until about
 * a minute has passed, and returns the last answer. A file still pending
 * stays unusable; the person can ask again.
 *
 * @param read - One request for the check's outcome
 * @param signal - Stops waiting when the person leaves the screen
 * @param pollMs - Pause between requests; tests shorten it
 * @returns The last outcome: clean, rejected, failed or still pending
 */
export async function pollUploadCheck<TOutcome extends { outcome: UploadOutcome['outcome'] }>(
  read: (signal?: AbortSignal) => Promise<TOutcome>,
  signal?: AbortSignal,
  pollMs = UPLOAD_CHECK_POLL_MS,
): Promise<TOutcome> {
  const deadline = Date.now() + UPLOAD_CHECK_WAIT_MS;
  let check = await read(signal);
  while (check.outcome === 'pending' && Date.now() < deadline) {
    await pause(pollMs, signal);
    check = await read(signal);
  }
  return check;
}

/** How an upload control completes a file and waits for its check. */
export interface UploadChecker {
  /** Tells the API the file arrived, then waits for the check. Again after a failure, queues a new check. */
  completeAndCheck: (documentId: string, signal?: AbortSignal) => Promise<UploadOutcome>;
  /** Waits once more for a check that has not finished. */
  waitForCheck: (documentId: string) => Promise<UploadOutcome>;
}
