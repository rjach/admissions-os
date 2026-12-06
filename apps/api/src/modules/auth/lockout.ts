import type { GlobalDb } from '../../platform/db/database';

/** Wrong passwords and wrong codes count together. Five in a row lock the account. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60_000;

/** @returns true while the account is locked */
export function isLocked(user: { lockedUntil: Date | null }, now: Date): boolean {
  return user.lockedUntil !== null && user.lockedUntil.getTime() > now.getTime();
}

/**
 * Counts a wrong password or code, and locks the account at the limit. The
 * count is incremented in the database, so parallel attempts are all counted.
 *
 * @returns true when this attempt locked the account
 */
export async function recordFailedAttempt(
  globalDb: GlobalDb,
  userId: string,
  now: Date,
): Promise<boolean> {
  const counted = await globalDb.user.update({
    where: { id: userId },
    data: { failedSignInCount: { increment: 1 } },
    select: { failedSignInCount: true },
  });
  if (counted.failedSignInCount < MAX_FAILED_ATTEMPTS) return false;
  await globalDb.user.update({
    where: { id: userId },
    data: { lockedUntil: new Date(now.getTime() + LOCKOUT_MS), failedSignInCount: 0 },
    select: { id: true },
  });
  return true;
}
