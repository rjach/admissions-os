import type { GlobalDb } from '../db/database';

/**
 * Wrong passwords and wrong codes count together. Five in a row lock the
 * account for 15 minutes.
 *
 * Every attempt is claimed in the database before the password or code is
 * checked. The claim is one conditional update, so ten parallel guesses get at
 * most five claims, and only claimed attempts are ever checked.
 */

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60_000;

const notLockedAt = (now: Date) => [
  { lockedUntil: { isSet: false } },
  { lockedUntil: null },
  { lockedUntil: { lte: now } },
];

/**
 * Claims one attempt before it is checked.
 *
 * @returns false when the account is locked or has no attempts left; refuse without checking
 */
export async function claimAttempt(
  globalDb: GlobalDb,
  userId: string,
  now: Date,
): Promise<boolean> {
  const claimed = await globalDb.user.updateMany({
    where: { id: userId, failedSignInCount: { lt: MAX_FAILED_ATTEMPTS }, OR: notLockedAt(now) },
    data: { failedSignInCount: { increment: 1 } },
  });
  return claimed.count === 1;
}

/**
 * Gives back the claim of a correct password. Earlier failures still count:
 * only a correct two-factor code clears them, so a stolen password does not
 * buy unlimited guesses at the code.
 */
export async function releaseAttempt(globalDb: GlobalDb, userId: string): Promise<void> {
  await globalDb.user.updateMany({
    where: { id: userId, failedSignInCount: { gt: 0 } },
    data: { failedSignInCount: { decrement: 1 } },
  });
}

/**
 * Locks the account once a failed attempt has used the last claim. Also
 * called when a claim is refused, so an account left at the limit by a
 * crashed request is locked for a while instead of forever.
 *
 * @returns true when this call locked the account
 */
export async function settleFailedAttempt(
  globalDb: GlobalDb,
  userId: string,
  now: Date,
): Promise<boolean> {
  const locked = await globalDb.user.updateMany({
    where: { id: userId, failedSignInCount: { gte: MAX_FAILED_ATTEMPTS } },
    data: { lockedUntil: new Date(now.getTime() + LOCKOUT_MS), failedSignInCount: 0 },
  });
  return locked.count === 1;
}
