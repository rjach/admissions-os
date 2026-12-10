import { AppError } from '../../platform/errors';

/**
 * Lost races on our billing records. Every change to an invoice writes the
 * invoice row, and every number taken writes its series row, inside one
 * transaction; on MongoDB a second transaction writing the same row loses a
 * write conflict, so two changes at once never both apply. The loser is told
 * to try again instead of getting an internal error.
 */

// Prisma's codes, read structurally: only platform/db may import the Prisma client's errors.
// P2034: the transaction lost a write conflict. P2002: a unique index refused a second row.
const RETRYABLE_CODES = new Set(['P2034', 'P2002']);

function prismaCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

/**
 * Runs a billing change and turns a lost race into a retryable refusal. The
 * transaction rolls back, giving back any number it took, so series have no gaps.
 *
 * @throws AppError conflict (`retry: concurrent_change`) when another writer won
 */
export async function retryableBillingChange<TResult>(
  change: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await change();
  } catch (error) {
    if (RETRYABLE_CODES.has(String(prismaCode(error)))) {
      throw new AppError(
        'conflict',
        'Someone changed these billing records at the same moment. Try again',
        { issues: [{ path: 'retry', message: 'concurrent_change' }] },
      );
    }
    throw error;
  }
}
