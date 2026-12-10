import type { StudentStageGate } from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { hasCurrentConsent } from '../consent';

/**
 * Whether one gate is passed, read from the records a named person completes
 * (`docs/03-workflows.md`): the student's current consent, a signed service
 * agreement, a file approval that still counts, and an application whose CoE is issued.
 *
 * @param studentId - A student already loaded through the tenant client
 */
export async function isGatePassed(
  db: TenantTransaction,
  studentId: string,
  gate: StudentStageGate,
): Promise<boolean> {
  switch (gate) {
    case 'current_consent':
      // Given in the portal or recorded from paper, and not withdrawn since.
      return hasCurrentConsent(db, studentId);
    case 'signed_agreement':
      return (await db.serviceAgreement.count({ where: { studentId, status: 'signed' } })) > 0;
    case 'file_approval':
      return (
        (await db.fileApproval.count({
          where: {
            studentId,
            // On MongoDB `{ revokedAt: null }` alone misses a field never written (L-003).
            OR: [{ revokedAt: { isSet: false } }, { revokedAt: null }],
          },
        })) > 0
      );
    case 'coe_issued':
      // An application deferred or withdrawn after its CoE no longer counts.
      return (await db.application.count({ where: { studentId, stage: 'coe_issued' } })) > 0;
  }
}

/**
 * Refuses a stage move whose gates are not passed. The issue names each
 * gate still open, as a code the web app words.
 *
 * @param gates - From gatesForMove
 * @throws AppError conflict listing the gates not passed
 */
export async function assertGatesPassed(
  db: TenantTransaction,
  studentId: string,
  gates: readonly StudentStageGate[],
): Promise<void> {
  const open: StudentStageGate[] = [];
  for (const gate of gates) {
    // At most two gates per move, each one count query on an index.
    if (!(await isGatePassed(db, studentId, gate))) open.push(gate);
  }
  if (open.length === 0) return;
  throw new AppError('conflict', 'This stage needs a step a named person has not completed yet', {
    issues: open.map((gate) => ({ path: 'gate', message: gate })),
    logContext: { studentId, gates: open.join(',') },
  });
}
