import { randomInt } from 'node:crypto';
import { hashToken, tokenHashesMatch } from '../auth/tokens';
import type { TenantTransaction } from '../db/database';

/**
 * Portal one-time codes (founder's decision, area 8): six digits, sent to the
 * account's email, stored hashed, valid for 10 minutes and for 5 tries. Every
 * sign-in needs a new code, so every new device gets one.
 *
 * Each try first claims a slot with one conditional write bound to the stored
 * code, so parallel guesses get no more than the limit between them, and a try
 * read before a new code was sent never counts against the new one.
 */

const CODE_DIGITS = 6;
const CODE_SPACE = 10 ** CODE_DIGITS;
const MINUTE_MS = 60_000;

export const PORTAL_CODE_LIFETIME_MS = 10 * MINUTE_MS;
/** Tries on one code. At the limit the code is cleared and a new one must be sent. */
export const MAX_CODE_ATTEMPTS = 5;
/** Codes one account can be sent within the window, so nobody can flood the student's inbox. */
export const MAX_CODES_PER_WINDOW = 5;
export const CODE_SEND_WINDOW_MS = 60 * MINUTE_MS;

const MASK = '•••';

/** @returns Six random digits from the platform's CSPRNG */
export function createOneTimeCode(): string {
  return randomInt(0, CODE_SPACE).toString().padStart(CODE_DIGITS, '0');
}

/**
 * The stored form of a code. Bound to the account, so one hash is worth
 * nothing for another account.
 */
export function hashOneTimeCode(accountId: string, code: string): string {
  return hashToken(`${accountId}:${code}`);
}

/**
 * Shows where a code went without showing the address: `n•••@synthetic.invalid`.
 *
 * @param email - Personal data. Never logged
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return MASK;
  return `${email.slice(0, 1)}${MASK}${email.slice(at)}`;
}

/** The sends still inside the window. Older ones are dropped, so the list stays short. */
export function recentCodeSends(sentAt: readonly Date[], now: Date): Date[] {
  const windowStart = now.getTime() - CODE_SEND_WINDOW_MS;
  return sentAt.filter((sent) => sent.getTime() > windowStart);
}

/**
 * Stores a new code for an account, replacing any earlier one, unless the
 * account has had its share of codes in the window.
 *
 * @param account - The account, with the sends recorded on it
 * @returns The code to send and its expiry, or null when the cap is reached
 */
export async function issueOneTimeCode(
  db: TenantTransaction,
  account: { id: string; codeSentAt: readonly Date[] },
  now: Date,
): Promise<{ code: string; expiresAt: Date } | null> {
  const recent = recentCodeSends(account.codeSentAt, now);
  if (recent.length >= MAX_CODES_PER_WINDOW) return null;
  const code = createOneTimeCode();
  const expiresAt = new Date(now.getTime() + PORTAL_CODE_LIFETIME_MS);
  await db.portalAccount.update({
    where: { id: account.id },
    data: {
      codeHash: hashOneTimeCode(account.id, code),
      codeExpiresAt: expiresAt,
      codeAttemptCount: 0,
      codeSentAt: [...recent, now],
    },
    select: { id: true },
  });
  return { code, expiresAt };
}

/**
 * - `accepted`: the code was right; it is now used up.
 * - `wrong`: a wrong code; tries remain.
 * - `exhausted`: a wrong code that used the last try; the code is cleared.
 * - `no_code`: no live code to try (none sent, expired, used, or out of tries).
 */
export type CodeCheck = 'accepted' | 'wrong' | 'exhausted' | 'no_code';

const CLEARED_CODE = { codeHash: null, codeExpiresAt: null, codeAttemptCount: 0 } as const;

/**
 * Checks a code against an account's live code. Call inside the account's organisation.
 *
 * @param code - From the request: six digits, already validated
 */
export async function checkOneTimeCode(
  db: TenantTransaction,
  accountId: string,
  code: string,
  now: Date,
): Promise<CodeCheck> {
  const account = await db.portalAccount.findUnique({
    where: { id: accountId },
    select: { codeHash: true },
  });
  const storedHash = account?.codeHash;
  if (!storedHash) return 'no_code';

  const claimed = await db.portalAccount.updateMany({
    where: {
      id: accountId,
      codeHash: storedHash,
      codeExpiresAt: { gt: now },
      codeAttemptCount: { lt: MAX_CODE_ATTEMPTS },
    },
    data: { codeAttemptCount: { increment: 1 } },
  });
  if (claimed.count !== 1) return 'no_code';

  if (tokenHashesMatch(storedHash, hashOneTimeCode(accountId, code))) {
    // Single use: only one of two parallel right answers can clear it.
    const used = await db.portalAccount.updateMany({
      where: { id: accountId, codeHash: storedHash },
      data: CLEARED_CODE,
    });
    return used.count === 1 ? 'accepted' : 'no_code';
  }

  const cleared = await db.portalAccount.updateMany({
    where: { id: accountId, codeHash: storedHash, codeAttemptCount: { gte: MAX_CODE_ATTEMPTS } },
    data: CLEARED_CODE,
  });
  return cleared.count === 1 ? 'exhausted' : 'wrong';
}
