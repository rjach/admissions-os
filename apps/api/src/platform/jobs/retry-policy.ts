/**
 * How long a failed job waits before its next attempt: doubling from
 * `RETRY_BASE_MS`, capped at `RETRY_MAX_MS`. No jitter: jobs fail one by one,
 * not in herds, and a fixed schedule is easier to reason about in a log.
 */

export const RETRY_BASE_MS = 10_000;
export const RETRY_MAX_MS = 15 * 60_000;
const DOUBLING = 2;

/**
 * @param attempt - The attempt that just failed, from 1
 * @returns Milliseconds to wait before the next attempt
 */
export function retryDelayMs(attempt: number): number {
  const exponent = Math.max(0, Math.floor(attempt) - 1);
  return Math.min(RETRY_BASE_MS * DOUBLING ** exponent, RETRY_MAX_MS);
}
