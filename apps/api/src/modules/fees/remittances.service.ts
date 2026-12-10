import { type PageQuery, type RecordRemittanceBody, type Remittance } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { nocGateRefusal } from '../applications';
import { loadMemberNames, memberRef } from '../members';
import { isoDay } from '../providers';
import { assertIdCursor, studentScope, type StudentWhere } from '../students';
import { feeStudentScope } from './fee-scope';
import type { FeeWork } from './fee-work';

/**
 * Remittance to the institution (`docs/03-workflows.md`, step 7): the bank,
 * date, amount and currency, and reference of money sent for one
 * application. Recorded only once the NOC is issued: the bank will not remit
 * without it (`np.noc-before-payment`).
 */

/**
 * Whose applications a person may record remittances on: student staff by
 * their student scope; finance by their fee scope (students of their
 * branches), reaching only the application's ID and NOC status.
 */
function remittanceStudentScope(actor: Actor, actorMemberId: string): StudentWhere {
  return actor.role === 'finance'
    ? feeStudentScope(actor, actorMemberId)
    : studentScope(actor, actorMemberId);
}

async function loadRemittanceApplication(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  applicationId: string,
): Promise<{ id: string; studentId: string; nocIssued: boolean }> {
  const application = await db.application.findUnique({
    where: { id: applicationId },
    select: { id: true, studentId: true, nocStatus: true },
  });
  if (!application) throw notFound('Application', { applicationId });
  const visible = await db.student.count({
    where: {
      AND: [{ id: application.studentId }, remittanceStudentScope(actor, actorMemberId)],
    },
  });
  if (visible === 0) throw notFound('Application', { applicationId });
  return {
    id: application.id,
    studentId: application.studentId,
    nocIssued: application.nocStatus === 'issued',
  };
}

/**
 * Records money sent to the institution for an application.
 *
 * @throws AppError not_found outside scope; conflict (`noc_gate: noc_not_issued`, rule
 *   `np.noc-before-payment`) unless the NOC is issued; invalid_input for a date in the future
 */
export async function recordRemittance(
  work: FeeWork,
  request: { applicationId: string; body: RecordRemittanceBody },
): Promise<{ remittanceId: string; applicationId: string }> {
  const { db, actor } = work;
  const { body } = request;
  const application = await loadRemittanceApplication(
    db,
    actor,
    work.memberId,
    request.applicationId,
  );
  if (!application.nocIssued) throw nocGateRefusal(application.id);
  if (body.paidOn > isoDay(work.now)) {
    throw new AppError('invalid_input', 'A date cannot be in the future', {
      issues: [{ path: 'body.paidOn', message: 'Expected a date on or before today' }],
    });
  }
  const created = await db.remittance.create({
    data: {
      orgId: actor.orgId,
      applicationId: application.id,
      studentId: application.studentId,
      bank: body.bank,
      paidOn: body.paidOn,
      amountMinor: body.amountMinor,
      currency: body.currency,
      reference: body.reference,
      recordedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { remittanceId: created.id, applicationId: application.id };
}

/**
 * One page of an application's remittances, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listRemittances(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { applicationId: string; page: PageQuery },
): Promise<{ items: Remittance[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const application = await loadRemittanceApplication(
    db,
    actor,
    actorMemberId,
    request.applicationId,
  );
  const rows = await db.remittance.findMany({
    where: {
      AND: [{ applicationId: application.id }, page.cursor ? { id: { lt: page.cursor } } : {}],
    },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: {
      id: true,
      applicationId: true,
      bank: true,
      paidOn: true,
      amountMinor: true,
      currency: true,
      reference: true,
      recordedByMemberId: true,
      createdAt: true,
    },
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.recordedByMemberId),
  );
  return {
    items: pageRows.map((row) => ({
      id: row.id,
      applicationId: row.applicationId,
      bank: row.bank,
      paidOn: row.paidOn,
      amountMinor: row.amountMinor,
      currency: row.currency,
      reference: row.reference,
      recordedBy: memberRef(names, row.recordedByMemberId),
      recordedAt: row.createdAt.toISOString(),
    })),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
