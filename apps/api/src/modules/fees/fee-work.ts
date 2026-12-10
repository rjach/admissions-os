import { formatDocumentNumber, type DocumentNumberKind } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';

/** What a change to fee records needs: the transaction, who acts, the time and the packs. */
export interface FeeWork {
  db: TenantTransaction;
  actor: Actor;
  memberId: string;
  now: Date;
  packs: PackLibrary;
  requestId: string;
}

// Prisma's codes, read structurally: only platform/db may import the Prisma client's errors.
// P2034: the transaction lost a write conflict. P2002: a unique index refused a second row,
// which for fee records means two writers created the same series, account or number at once.
const WRITE_CONFLICT_CODE = 'P2034';
const UNIQUE_VIOLATION_CODE = 'P2002';

function prismaCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

/** Whether an error means another request changed the same fee records at the same moment. */
export function isConcurrentFeeChange(error: unknown): boolean {
  const code = prismaCode(error);
  return code === WRITE_CONFLICT_CODE || code === UNIQUE_VIOLATION_CODE;
}

/**
 * The refusal for a change that lost a race with another one. Nothing was
 * written: the transaction rolls back, and a number it took is given back.
 * The client may send the same request again.
 */
export function concurrentFeeChange(): AppError {
  return new AppError(
    'conflict',
    'Someone changed these fee records at the same moment. Try again',
    { issues: [{ path: 'retry', message: 'concurrent_change' }] },
  );
}

/**
 * Runs a fee change and turns a lost write conflict into a refusal the
 * client can retry, instead of an internal error. The conflict is raised by
 * the database at the write, inside the route's transaction; throwing here
 * rolls that transaction back.
 *
 * @param change - The service call
 * @throws AppError conflict (`retry: concurrent_change`) when another writer won
 */
export async function retryableFeeChange<TResult>(
  change: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await change();
  } catch (error) {
    if (isConcurrentFeeChange(error)) throw concurrentFeeChange();
    throw error;
  }
}

/**
 * Takes the student's fee account for this transaction: increments its
 * counter, creating it on the first fee record. Every change to a student's
 * fee records does this first, so two at once conflict at this write and one
 * of them is refused. Prisma's conditional writes on MongoDB are not atomic
 * on their own (`docs/learning-log.md`, 6 December 2026); the conflict is.
 *
 * @param studentId - A student already loaded through the tenant client
 */
export async function holdFeeAccount(work: FeeWork, studentId: string): Promise<void> {
  const { orgId } = work.actor;
  await work.db.feeAccount.upsert({
    where: { orgId_studentId: { orgId, studentId } },
    create: { orgId, studentId, version: 1 },
    update: { version: { increment: 1 } },
    select: { id: true },
  });
}

const FIRST_SEQUENCE = 1;

/**
 * The next number in the organisation's series, taken inside the change's
 * transaction. Two writers at once conflict on the series row; a rolled-back
 * change gives its number back, so the series has no gaps and no number is
 * ever on two documents (the unique index on the document is the backstop).
 *
 * @returns The printed number, for example `INV-000001`
 */
export async function takeNextNumber(work: FeeWork, kind: DocumentNumberKind): Promise<string> {
  const { orgId } = work.actor;
  const series = await work.db.numberSeries.upsert({
    where: { orgId_kind: { orgId, kind } },
    create: { orgId, kind, next: FIRST_SEQUENCE + 1 },
    update: { next: { increment: 1 } },
    select: { next: true },
  });
  return formatDocumentNumber(kind, series.next - 1);
}
