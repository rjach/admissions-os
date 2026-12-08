import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';

/** What a compliance request needs: the transaction, who acts, their membership, the time. */
export interface ComplianceWork {
  db: TenantTransaction;
  actor: Actor;
  memberId: string;
  now: Date;
  requestId: string;
}

/** Matches a record whose optional timestamp was never set (L-003: unset is not null on MongoDB). */
export function unset<TField extends string>(field: TField) {
  return { OR: [{ [field]: { isSet: false } }, { [field]: null }] } as {
    OR: [Record<TField, { isSet: false }>, Record<TField, null>];
  };
}

/** Matches an office that has not been closed. */
export const OPEN_BRANCH = unset('closedAt');

/**
 * The offices whose compliance records a person sees: every office for the
 * owner, their own for a branch manager. Other roles reach compliance records
 * only through a grievance assigned to them.
 *
 * @returns A filter on Branch IDs, or on a record's `branchId`
 */
export function branchIdScope(actor: Actor): { in: string[] } | undefined {
  return actor.role === 'owner' ? undefined : { in: [...actor.branchIds] };
}

/** Whether an office is in the person's compliance scope. */
export function isBranchInScope(actor: Actor, branchId: string): boolean {
  return actor.role === 'owner' || actor.branchIds.includes(branchId);
}

/**
 * Whether a colleague is in the person's staff register scope: everyone for
 * the owner; for a branch manager, anyone sharing one of their offices.
 */
export function isMemberInScope(actor: Actor, memberBranchIds: readonly string[]): boolean {
  if (actor.role === 'owner') return true;
  return memberBranchIds.some((branchId) => actor.branchIds.includes(branchId));
}

/**
 * Loads an office in the person's scope. Outside it, or in another
 * organisation, it is "not found".
 *
 * @param options.open - Also require that the office is not closed
 * @throws AppError not_found
 */
export async function loadScopedBranch(
  work: ComplianceWork,
  branchId: string,
  options: { open?: boolean } = {},
): Promise<{ id: string; name: string }> {
  if (!isBranchInScope(work.actor, branchId)) throw notFound('Branch', { branchId });
  const branch = await work.db.branch.findFirst({
    where: { id: branchId, ...(options.open ? OPEN_BRANCH : {}) },
    select: { id: true, name: true },
  });
  if (!branch) throw notFound('Branch', { branchId });
  return branch;
}

// Prisma's codes, read structurally: only platform/db may import the Prisma client's errors.
// P2034: the transaction lost a write conflict. P2002: a unique index refused a second row,
// here two people recording a current licence or deposit for one office at once.
const RETRYABLE_CODES = new Set(['P2034', 'P2002']);

/**
 * Runs a change and turns a lost race with another writer into a conflict
 * the client may retry. Nothing was written: the transaction rolls back.
 *
 * @throws AppError conflict (`retry: concurrent_change`)
 */
export async function retryableChange<TResult>(change: () => Promise<TResult>): Promise<TResult> {
  try {
    return await change();
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && RETRYABLE_CODES.has(code)) {
      throw new AppError('conflict', 'Someone changed this record at the same moment. Try again', {
        issues: [{ path: 'retry', message: 'concurrent_change' }],
      });
    }
    throw error;
  }
}

/** A record changed between the read and the write. */
export function changedMeanwhile(resource: string, id: string): AppError {
  return new AppError('conflict', `This ${resource} changed meanwhile. Reload and try again`, {
    logContext: { resourceId: id },
  });
}

/**
 * Refuses a date after today, for a date that records something that happened.
 *
 * @throws AppError invalid_input naming the path, never the value
 */
export function assertNotFuture(date: string, today: string, path: string): void {
  if (date > today) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path, message: 'The date cannot be in the future' }],
    });
  }
}

/** The shape of a cursor page, as every list returns it. */
export function pageFrom<TRow extends { id: string }, TItem>(
  rows: readonly TRow[],
  limit: number,
  toItem: (row: TRow) => TItem,
): { items: TItem[]; nextCursor: string | null } {
  const pageRows = rows.slice(0, limit);
  return {
    items: pageRows.map(toItem),
    nextCursor: rows.length > limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
