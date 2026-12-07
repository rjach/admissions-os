import {
  isNocChecklistRule,
  NOC_BEFORE_PAYMENT_RULE,
  NOC_RELIED_ON_STAGES,
  type ApplicationStage,
  type Noc,
  type NocDocuments,
  type NocStatus,
  type RecordNocBody,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { memberRef, type MemberNames } from '../members';
import { isoDay } from '../providers';
import { loadVisibleApplication } from './application-scope';
import type { ApplicationWork } from './applications.service';

/**
 * The No Objection Certificate on an application (`docs/03-workflows.md`,
 * step 7). Recorded by a person; the NOC gate (`np.noc-before-payment`) keeps
 * the application out of `accepted_deposit_paid` until it is issued.
 */

export const NOC_FIELDS = {
  nocStatus: true,
  nocAppliedOn: true,
  nocIssuedOn: true,
  nocNumber: true,
  nocRecordedByMemberId: true,
  nocRecordedAt: true,
} as const;

export interface NocRow {
  nocStatus: NocStatus | null;
  nocAppliedOn: string | null;
  nocIssuedOn: string | null;
  nocNumber: string | null;
  nocRecordedByMemberId: string | null;
  nocRecordedAt: Date | null;
}

/** The output form of an application's NOC, or null when none is recorded. */
export function toNoc(row: NocRow, names: MemberNames): Noc | null {
  if (row.nocStatus === null || row.nocAppliedOn === null || row.nocRecordedAt === null) {
    return null;
  }
  return {
    status: row.nocStatus,
    appliedOn: row.nocAppliedOn,
    issuedOn: row.nocIssuedOn,
    nocNumber: row.nocNumber,
    recordedBy: memberRef(names, row.nocRecordedByMemberId),
    recordedAt: row.nocRecordedAt.toISOString(),
  };
}

/**
 * The refusal for a move the NOC gate holds: the gate code and the pack rule
 * it enforces, so the web can say what to do and cite why.
 */
export function nocGateRefusal(applicationId: string): AppError {
  return new AppError('conflict', 'This stage needs an issued NOC recorded on the application', {
    issues: [
      { path: 'noc_gate', message: 'noc_not_issued' },
      { path: 'rule', message: NOC_BEFORE_PAYMENT_RULE },
    ],
    logContext: { applicationId },
  });
}

function assertNotInFuture(day: string, today: string, path: string): void {
  // ISO dates of equal length sort as text in date order.
  if (day <= today) return;
  throw new AppError('invalid_input', 'A date cannot be in the future', {
    issues: [{ path, message: 'Expected a date on or before today' }],
  });
}

function isReliedOn(stage: ApplicationStage): boolean {
  return NOC_RELIED_ON_STAGES.some((relied) => relied === stage);
}

/**
 * Records or corrects the NOC on an application. The whole record is
 * replaced. Once the application is at a stage that relied on an issued NOC
 * (deposit paid, CoE issued), the NOC cannot go back to `applied`; the write
 * is conditional on that, so a stage move at the same time cannot slip past.
 *
 * @throws AppError not_found outside scope; invalid_input for a date in the future;
 *   conflict when an issued NOC the payment relied on would be taken back
 */
export async function recordNoc(
  work: ApplicationWork,
  request: { applicationId: string; body: RecordNocBody },
): Promise<{ applicationId: string; studentId: string }> {
  const { db, actor, now } = work;
  const { body } = request;
  const application = await loadVisibleApplication(db, actor, work.memberId, request.applicationId);
  const today = isoDay(now);
  assertNotInFuture(body.appliedOn, today, 'body.appliedOn');
  if (body.status === 'issued') assertNotInFuture(body.issuedOn, today, 'body.issuedOn');

  const takesBackIssued = body.status === 'applied';
  if (takesBackIssued && isReliedOn(application.stage)) throw nocRelied(application.id);
  const written = await db.application.updateMany({
    where: {
      id: application.id,
      ...(takesBackIssued ? { stage: { notIn: [...NOC_RELIED_ON_STAGES] } } : {}),
    },
    data: {
      nocStatus: body.status,
      nocAppliedOn: body.appliedOn,
      nocIssuedOn: body.status === 'issued' ? body.issuedOn : null,
      nocNumber: body.status === 'issued' ? body.nocNumber : null,
      nocRecordedByMemberId: work.memberId,
      nocRecordedAt: now,
    },
  });
  if (written.count !== 1) throw nocRelied(application.id);
  return { applicationId: application.id, studentId: application.studentId };
}

function nocRelied(applicationId: string): AppError {
  return new AppError(
    'conflict',
    'The deposit was recorded against this issued NOC. Move the application back first',
    { issues: [{ path: 'noc', message: 'noc_relied_on' }], logContext: { applicationId } },
  );
}

const MAX_NOC_ITEMS = 50;

/**
 * The documents the NOC application needs, from the student's checklist:
 * items asked for by a `np` NOC rule, with their status, and NOC rules the
 * checklist could not decide yet.
 *
 * @param studentId - A student already loaded through the tenant client
 */
export async function loadNocDocuments(
  db: TenantTransaction,
  studentId: string,
): Promise<NocDocuments> {
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId },
    select: { requirements: true, undetermined: true },
  });
  if (!checklist) return { checklistGenerated: false, items: [], undetermined: [] };
  const required = checklist.requirements.filter((requirement) =>
    requirement.reasons.some((reason) => isNocChecklistRule(reason.ruleId)),
  );
  const types = required.map((requirement) => requirement.documentType);
  const items =
    types.length === 0
      ? []
      : await db.checklistItem.findMany({
          where: { studentId, documentType: { in: types } },
          orderBy: { id: 'asc' },
          take: MAX_NOC_ITEMS,
          select: { id: true, documentType: true, status: true },
        });
  const itemOfType = new Map(items.map((item) => [item.documentType, item]));
  return {
    checklistGenerated: true,
    items: required.map((requirement) => {
      const item = itemOfType.get(requirement.documentType);
      return {
        checklistItemId: item?.id ?? null,
        documentType: requirement.documentType,
        nameEn: requirement.nameEn,
        status: item?.status ?? null,
      };
    }),
    undetermined: checklist.undetermined
      .filter((rule) => isNocChecklistRule(rule.ruleId))
      .map((rule) => ({
        ruleId: rule.ruleId,
        documentType: rule.documentType,
        missingFacts: rule.missingFacts,
      })),
  };
}
