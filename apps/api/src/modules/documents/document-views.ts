import type { DocumentVersion } from '@aos/shared';
import { memberRef, type MemberNames } from '../members';

/**
 * Purposes of a student's own files. Compliance files (licence, deposit,
 * premises, staff qualification, Release 1 area 7) have no student and are
 * never read here; every query in this module filters on the student, and the
 * ones that read the purpose also filter on these.
 */
export const STUDENT_DOCUMENT_PURPOSES = ['checklist', 'agreement'] as const;
export type StudentDocumentPurpose = (typeof STUDENT_DOCUMENT_PURPOSES)[number];

/**
 * Narrows a stored purpose to a student file's purpose.
 *
 * @returns true for `checklist` and `agreement` only
 */
export function isStudentDocumentPurpose(purpose: string): purpose is StudentDocumentPurpose {
  return (STUDENT_DOCUMENT_PURPOSES as readonly string[]).includes(purpose);
}

/** The fields of a document record that its view shows. Never the storage key. */
export const DOCUMENT_VERSION_FIELDS = {
  id: true,
  version: true,
  status: true,
  rejectionReason: true,
  uploaderKind: true,
  uploadedByMemberId: true,
  ticketIssuedAt: true,
  checkedAt: true,
  bytes: true,
  format: true,
  pages: true,
  sha256: true,
  decision: true,
  decisionReason: true,
  decidedByMemberId: true,
  decidedAt: true,
} as const;

export interface DocumentVersionRow {
  id: string;
  version: number | null;
  status: DocumentVersion['status'];
  rejectionReason: DocumentVersion['rejectionReason'];
  uploaderKind: DocumentVersion['uploadedBy']['kind'];
  uploadedByMemberId: string | null;
  ticketIssuedAt: Date;
  checkedAt: Date | null;
  bytes: number | null;
  format: string | null;
  pages: number | null;
  sha256: string | null;
  decision: DocumentVersion['decision'];
  decisionReason: string | null;
  decidedByMemberId: string | null;
  decidedAt: Date | null;
}

/** The members a document view names, for one loadMemberNames call. */
export function documentMemberIds(row: DocumentVersionRow): (string | null)[] {
  return [row.uploadedByMemberId, row.decidedByMemberId];
}

/**
 * The view of one uploaded file: its facts and its review, never its content or key.
 *
 * @param names - From loadMemberNames, covering documentMemberIds(row)
 */
export function toDocumentVersion(row: DocumentVersionRow, names: MemberNames): DocumentVersion {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    rejectionReason: row.rejectionReason,
    uploadedBy: { kind: row.uploaderKind, member: memberRef(names, row.uploadedByMemberId) },
    uploadedAt: row.ticketIssuedAt.toISOString(),
    checkedAt: row.checkedAt?.toISOString() ?? null,
    bytes: row.bytes,
    format: row.format,
    pages: row.pages,
    sha256: row.sha256,
    decision: row.decision,
    decisionReason: row.decisionReason,
    decidedBy: memberRef(names, row.decidedByMemberId),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}
