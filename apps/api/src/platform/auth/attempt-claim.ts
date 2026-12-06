/**
 * Lockout by claimed attempts. Each password or code attempt first claims a
 * slot with one conditional write: the count goes up only while the account is
 * not locked and under the limit. Only a claimed attempt is then checked, so
 * any number of requests in parallel can get no more than the limit of guesses.
 *
 * The filters work on any record with `failedSignInCount` and `lockedUntil`.
 */

/** Wrong passwords and wrong codes count together. Five in a row lock the account. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60_000;

/**
 * The condition under which an attempt may be claimed.
 *
 * On MongoDB `{ lockedUntil: null }` matches only a stored null, not a field
 * that was never written, so all three "not locked" cases are listed (L-003).
 *
 * @param now - The current time
 */
export function claimableAttempt(now: Date) {
  return {
    AND: [
      {
        OR: [
          { lockedUntil: { isSet: false } },
          { lockedUntil: null },
          { lockedUntil: { lte: now } },
        ],
      },
      { failedSignInCount: { lt: MAX_FAILED_ATTEMPTS } },
    ],
  };
}

/** The write that claims an attempt. */
export const CLAIM_ATTEMPT = { failedSignInCount: { increment: 1 } } as const;

/** Gives back an attempt that turned out right, so a correct password does not count. */
export const RELEASE_ATTEMPT = { failedSignInCount: { decrement: 1 } } as const;

/** The condition under which a failed attempt locks the account: the limit is reached. */
export const LIMIT_REACHED = { failedSignInCount: { gte: MAX_FAILED_ATTEMPTS } } as const;

/**
 * The write that locks the account.
 *
 * @param now - The current time
 */
export function lockUntil(now: Date) {
  return { lockedUntil: new Date(now.getTime() + LOCKOUT_MS), failedSignInCount: 0 };
}
