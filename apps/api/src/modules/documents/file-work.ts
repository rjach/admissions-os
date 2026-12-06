import { findForbiddenWording } from '../ai';
import type { AuditActor } from '../../platform/audit/audit';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { studentScope } from '../students';

/**
 * What every change to a student's file needs: the transaction, who acts (for
 * the audit log), the request and the time. A colleague acts now; the student
 * portal will act as the student later, with `memberId` null.
 */
export interface FileWork {
  db: TenantTransaction;
  /** Who is written to the audit log: a user in this organisation, or the system in a job. */
  auditActor: AuditActor;
  /** The colleague acting, or null when the student acts from the portal or a job acts. */
  memberId: string | null;
  requestId: string;
  now: Date;
}

/** A colleague's work on a file: the same, with their role and branches for scope. */
export interface StaffFileWork extends FileWork {
  actor: Actor;
  memberId: string;
}

export interface VisibleFile {
  id: string;
  branchId: string;
  destinationCountry: string | null;
}

/**
 * Loads a student whose file the colleague may see. Outside their scope, or in
 * another organisation, it is "not found", so an ID reveals nothing.
 *
 * @throws AppError not_found
 */
export async function loadVisibleFile(
  work: StaffFileWork,
  studentId: string,
): Promise<VisibleFile> {
  const student = await work.db.student.findFirst({
    where: { AND: [{ id: studentId }, studentScope(work.actor, work.memberId)] },
    select: { id: true, branchId: true, destinationCountry: true },
  });
  if (!student) throw notFound('Student', { studentId });
  return student;
}

/**
 * Refuses wording we never ship in text a student reads or a template holds:
 * promised outcomes, outcome predictions, and verdicts on a document or a person.
 * A reviewer says what is missing or what differs.
 *
 * @param text - What the person wrote
 * @param path - Where it came from, for the error
 * @throws AppError invalid_input, naming the path and never the text
 */
export function assertPermittedWording(text: string, path: string): void {
  const hit = findForbiddenWording(text);
  if (!hit) return;
  throw new AppError('invalid_input', 'The request is not valid', {
    issues: [
      {
        path,
        message:
          'Say what is missing or what differs. Do not promise an outcome or judge whether a document or a person is genuine.',
      },
    ],
    logContext: { wordingCategory: hit.category },
  });
}

/**
 * The organisation's work on a student's file, ended by a conflict: someone
 * else changed the record between the read and the write.
 */
export function changedMeanwhile(resource: string, id: string): AppError {
  return new AppError('conflict', `This ${resource} changed meanwhile. Reload and try again`, {
    logContext: { resourceId: id },
  });
}
