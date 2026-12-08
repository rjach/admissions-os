import {
  canMoveAgreement,
  type ChecklistItemStatus,
  type PortalAgreement,
  type PortalChecklist,
  type PortalSponsorList,
  type SponsorListIssuer,
  type UploadCompletion,
} from '@aos/shared';
import { resolveCorridor, type PackLibrary } from '@aos/shared/packs';
import { studentAuditActor } from '../../platform/audit/audit';
import type { StudentActor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import type { DocumentStorage } from '../../platform/storage/storage';
import { changedMeanwhile, type FileWork } from './file-work';
import { issueChecklistUploadTicket, readUploadCheck, receiveUpload } from './uploads.service';

/**
 * The student's own file in the student portal: the checklist, uploads with
 * the student as uploader, the sponsor list and the service agreement. Every
 * function takes the student from the portal session; an ID in a path is a
 * claim that is checked against that student, and anything else is not found.
 *
 * Uploads go through the same ticket, quarantine and background check as a
 * colleague's (uploads.service.ts, upload-check.service.ts).
 */

/** A checklist is bounded by the packs; this cap only stops a runaway read. */
const MAX_CHECKLIST_ITEMS = 200;
const CORRIDOR_SEPARATOR = '-';

/**
 * Where a student may upload: an item still asked for, sent back, or uploaded
 * and not yet opened by a reviewer (a new upload supersedes it). Not while a
 * reviewer has it open, once approved, or when marked not applicable: those
 * are a colleague's to reopen.
 */
export const STUDENT_UPLOAD_STATUSES: readonly ChecklistItemStatus[] = [
  'missing',
  'returned',
  'uploaded',
];

/**
 * The file work of the student in the portal: audited as the student, no colleague.
 *
 * @param student - From the portal session
 */
export function portalFileWork(
  db: TenantTransaction,
  student: StudentActor,
  requestId: string,
  now: Date,
): FileWork {
  return { db, auditActor: studentAuditActor(student), memberId: null, requestId, now };
}

/** Whether the student may upload to an item in this state. */
export function studentMayUpload(item: {
  status: ChecklistItemStatus;
  inCurrentChecklist: boolean;
}): boolean {
  return item.inCurrentChecklist && STUDENT_UPLOAD_STATUSES.includes(item.status);
}

/**
 * The student's checklist: each item the file needs now, with why, its
 * status, the return reason while returned, and whether an upload is open.
 *
 * @param studentId - From the portal session
 */
export async function readOwnChecklist(
  db: TenantTransaction,
  studentId: string,
): Promise<PortalChecklist> {
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId },
    select: { requirements: { select: { documentType: true, reasons: true } } },
  });
  if (!checklist) return { items: [] };
  const items = await db.checklistItem.findMany({
    where: { studentId, inCurrentChecklist: true },
    orderBy: { id: 'asc' },
    take: MAX_CHECKLIST_ITEMS,
    select: {
      id: true,
      documentType: true,
      nameEn: true,
      status: true,
      statusReason: true,
      inCurrentChecklist: true,
    },
  });
  const reasons = new Map(
    checklist.requirements.map((requirement) => [
      requirement.documentType,
      requirement.reasons.map((reason) => reason.reasonEn),
    ]),
  );
  return {
    items: items.map((item) => ({
      id: item.id,
      name: item.nameEn,
      why: reasons.get(item.documentType) ?? [],
      status: item.status,
      returnReason: item.status === 'returned' ? item.statusReason : null,
      uploadAllowed: studentMayUpload(item),
    })),
  };
}

function refuseUpload(itemId: string): AppError {
  return new AppError('conflict', 'This document does not take an upload now', {
    logContext: { itemId },
  });
}

async function loadOwnItem(db: TenantTransaction, studentId: string, itemId: string) {
  const item = await db.checklistItem.findFirst({
    where: { id: itemId, studentId },
    select: { id: true, status: true, inCurrentChecklist: true },
  });
  if (!item) throw notFound('Checklist item', { itemId });
  return item;
}

/**
 * Issues a ticket for the student to upload a file to one of their items.
 *
 * @throws AppError not_found for an item not the student's; conflict when the item takes no
 *   upload from the student; storage_not_configured without storage
 */
export async function issueOwnUploadTicket(
  work: FileWork,
  storage: DocumentStorage,
  request: { studentId: string; itemId: string },
): Promise<{ documentId: string; uploadUrl: string; fields: Record<string, string> }> {
  const item = await loadOwnItem(work.db, request.studentId, request.itemId);
  if (!studentMayUpload(item)) throw refuseUpload(item.id);
  return issueChecklistUploadTicket(work, storage, {
    studentId: request.studentId,
    itemId: item.id,
    uploader: { kind: 'student', studentId: request.studentId },
  });
}

/** Loads one checklist upload the student made. Anyone else's upload is not found. */
async function loadOwnUpload(db: TenantTransaction, studentId: string, documentId: string) {
  const document = await db.document.findFirst({
    where: {
      id: documentId,
      studentId,
      purpose: 'checklist',
      uploaderKind: 'student',
      uploadedByStudentId: studentId,
    },
    select: { id: true, checklistItemId: true },
  });
  if (!document?.checklistItemId) throw notFound('Document', { documentId });
  return { id: document.id, checklistItemId: document.checklistItemId };
}

/**
 * Records that the student's browser sent the file, and queues its check.
 * Refused when the item stopped taking the student's uploads meanwhile.
 *
 * @throws AppError not_found for an upload not the student's; conflict as above or when checked already
 */
export async function completeOwnUpload(
  work: FileWork,
  request: { studentId: string; documentId: string },
): Promise<UploadCompletion> {
  const document = await loadOwnUpload(work.db, request.studentId, request.documentId);
  const item = await loadOwnItem(work.db, request.studentId, document.checklistItemId);
  if (!studentMayUpload(item)) throw refuseUpload(item.id);
  return receiveUpload(work, {
    studentId: request.studentId,
    documentId: document.id,
    allowAgreement: false,
  });
}

/**
 * Where the check of the student's upload stands.
 *
 * @throws AppError not_found for an upload not the student's
 */
export async function readOwnUploadCheck(
  work: FileWork,
  request: { studentId: string; documentId: string },
): Promise<UploadCompletion> {
  const document = await loadOwnUpload(work.db, request.studentId, request.documentId);
  return readUploadCheck(work, { studentId: request.studentId, documentId: document.id });
}

/**
 * Which issuer group a pack's `issued_by_en` falls in. Read from the pack
 * text, so a document type added to a pack lands on the list without a code
 * change. "Employer, registrar or ward office" counts as a ward office.
 */
const ISSUER_PATTERNS: readonly { issuer: SponsorListIssuer; pattern: RegExp }[] = [
  { issuer: 'bank', pattern: /\bbank\b/i },
  { issuer: 'ward_office', pattern: /\bward\b/i },
];

/**
 * The issuer groups a pack's issuer text names.
 *
 * @param issuedBy - `issued_by_en` from the pack, or undefined
 */
export function sponsorIssuersOf(issuedBy: string | undefined): SponsorListIssuer[] {
  if (issuedBy === undefined) return [];
  return ISSUER_PATTERNS.filter(({ pattern }) => pattern.test(issuedBy)).map(
    ({ issuer }) => issuer,
  );
}

/**
 * The student's checklist items issued by a bank or a ward office, grouped by
 * issuer, from the corridor's packs. English only: the packs hold no Nepali
 * names, and Nepali text needs a native speaker's review.
 *
 * @param studentId - From the portal session
 */
export async function readSponsorList(
  db: TenantTransaction,
  packs: PackLibrary,
  studentId: string,
): Promise<PortalSponsorList> {
  const empty: PortalSponsorList = { language: 'en', groups: [] };
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId },
    select: { corridorCode: true },
  });
  if (!checklist) return empty;
  const [source = '', destination = ''] = checklist.corridorCode.split(CORRIDOR_SEPARATOR);
  const corridor = resolveCorridor(packs, source, destination);
  if (!corridor.ok) return empty;
  const items = await db.checklistItem.findMany({
    where: { studentId, inCurrentChecklist: true },
    orderBy: { id: 'asc' },
    take: MAX_CHECKLIST_ITEMS,
    select: { id: true, documentType: true, nameEn: true },
  });
  const groups = new Map<SponsorListIssuer, PortalSponsorList['groups'][number]['items']>();
  for (const item of items) {
    const type = corridor.corridor.documentTypes.get(item.documentType);
    for (const issuer of sponsorIssuersOf(type?.issued_by_en)) {
      const group = groups.get(issuer) ?? [];
      group.push({
        id: item.id,
        name: item.nameEn,
        issuedBy: type?.issued_by_en ?? '',
        notes: type?.notes_en ?? null,
      });
      groups.set(issuer, group);
    }
  }
  return {
    language: 'en',
    groups: ISSUER_PATTERNS.flatMap(({ issuer }) => {
      const group = groups.get(issuer);
      return group ? [{ issuer, items: group }] : [];
    }),
  };
}

/** Agreement states a student sees. Drafts are still being prepared; void ones are replaced. */
const STUDENT_VISIBLE_AGREEMENT_STATUSES = ['sent', 'signed'] as const;

/**
 * The latest agreement handed to the student, sent or signed.
 *
 * @param studentId - From the portal session
 */
export async function readOwnAgreement(
  db: TenantTransaction,
  studentId: string,
): Promise<PortalAgreement> {
  const row = await db.serviceAgreement.findFirst({
    where: { studentId, status: { in: [...STUDENT_VISIBLE_AGREEMENT_STATUSES] } },
    orderBy: { id: 'desc' },
    select: {
      id: true,
      status: true,
      renderedText: true,
      templateVersion: true,
      sentAt: true,
      signedAt: true,
      signedTypedName: true,
    },
  });
  if (!row || (row.status !== 'sent' && row.status !== 'signed')) return { agreement: null };
  return {
    agreement: {
      id: row.id,
      status: row.status,
      text: row.renderedText,
      version: row.templateVersion,
      sentAt: row.sentAt?.toISOString() ?? null,
      signedAt: row.signedAt?.toISOString() ?? null,
      signedName: row.signedTypedName,
    },
  };
}

/**
 * The student accepts the agreement in the portal by typing their full name
 * and ticking that they read it: method `portal_acceptance`, signed now.
 * Only an agreement handed to the student (`sent`) can be accepted, and only
 * once. The signed-agreement gate counts it like a signed copy.
 *
 * @param request.typedName - Stored as typed, never corrected
 * @throws AppError not_found for an agreement not the student's, or one still a draft;
 *   conflict when it is already signed or void, or changed meanwhile
 */
export async function signOwnAgreement(
  work: FileWork,
  student: StudentActor,
  request: { agreementId: string; typedName: string },
): Promise<{ studentId: string; agreementId: string; signedAt: string }> {
  const agreement = await work.db.serviceAgreement.findFirst({
    where: { id: request.agreementId, studentId: student.studentId },
    select: { id: true, status: true },
  });
  // A draft has not been handed to the student: to them it does not exist.
  if (!agreement || agreement.status === 'draft') {
    throw notFound('Agreement', { agreementId: request.agreementId });
  }
  if (agreement.status !== 'sent' || !canMoveAgreement(agreement.status, 'signed')) {
    throw new AppError('conflict', 'This agreement is already signed or no longer in force', {
      logContext: { agreementId: agreement.id, status: agreement.status },
    });
  }
  const signed = await work.db.serviceAgreement.updateMany({
    where: { id: agreement.id, studentId: student.studentId, status: 'sent' },
    data: {
      status: 'signed',
      signedAt: work.now,
      signatureMethod: 'portal_acceptance',
      signedRecordedByKind: 'student',
      signedRecordedByMemberId: null,
      signedByPortalAccountId: student.portalAccountId,
      signedTypedName: request.typedName,
    },
  });
  if (signed.count !== 1) throw changedMeanwhile('agreement', agreement.id);
  return {
    studentId: student.studentId,
    agreementId: agreement.id,
    signedAt: work.now.toISOString(),
  };
}

/** Agreements a student can have: one per generation. This only stops a runaway read. */
const MAX_OWN_AGREEMENTS = 100;

/**
 * The student's agreements as metadata (no text), newest first, for their
 * own data export. Drafts are included: they are data held about the student.
 *
 * @param studentId - From the portal session
 */
export async function listOwnAgreementSummaries(db: TenantTransaction, studentId: string) {
  const rows = await db.serviceAgreement.findMany({
    where: { studentId },
    orderBy: { id: 'desc' },
    take: MAX_OWN_AGREEMENTS,
    select: { id: true, status: true, templateVersion: true, sentAt: true, signedAt: true },
  });
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    version: row.templateVersion,
    sentAt: row.sentAt?.toISOString() ?? null,
    signedAt: row.signedAt?.toISOString() ?? null,
  }));
}
