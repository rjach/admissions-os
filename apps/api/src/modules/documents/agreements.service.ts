import { createHash } from 'node:crypto';
import {
  canMoveAgreement,
  renderTemplate,
  type Agreement,
  type AgreementListItem,
  type GenerateAgreementBody,
  type TemplatePlaceholder,
} from '@aos/shared';
import type { DirectoryDb } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor } from '../students';
import { DOCUMENT_VERSION_FIELDS, documentMemberIds, toDocumentVersion } from './document-views';
import {
  assertPermittedWording,
  changedMeanwhile,
  loadVisibleFile,
  type StaffFileWork,
} from './file-work';

/**
 * The service agreement (`docs/03-workflows.md`, step 3; 2083 regulations:
 * a written agreement before service). Generated from one template version,
 * handed over by a person, signed on paper and uploaded, or (later) accepted
 * in the portal. A newer agreement voids one not yet signed; a signed one is
 * never changed.
 */

const DATE_LENGTH = 'YYYY-MM-DD'.length;
const HASH_ALGORITHM = 'sha256';
const OPEN_STATUSES = ['draft', 'sent'] as const;

const AGREEMENT_LIST_FIELDS = {
  id: true,
  status: true,
  templateId: true,
  templateVersion: true,
  generatedAt: true,
  generatedByMemberId: true,
  sentAt: true,
  sentChannel: true,
  signedAt: true,
  signatureMethod: true,
} as const;

interface AgreementListRow {
  id: string;
  status: AgreementListItem['status'];
  templateId: string;
  templateVersion: number;
  generatedAt: Date;
  generatedByMemberId: string;
  sentAt: Date | null;
  sentChannel: AgreementListItem['sentChannel'];
  signedAt: Date | null;
  signatureMethod: AgreementListItem['signatureMethod'];
}

function toListItem(row: AgreementListRow, names: MemberNames): AgreementListItem {
  return {
    id: row.id,
    status: row.status,
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    generatedAt: row.generatedAt.toISOString(),
    generatedBy: memberRef(names, row.generatedByMemberId),
    sentAt: row.sentAt?.toISOString() ?? null,
    sentChannel: row.sentChannel,
    signedAt: row.signedAt?.toISOString() ?? null,
    signatureMethod: row.signatureMethod,
  };
}

/**
 * The student's agreements, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listAgreements(
  work: StaffFileWork,
  request: { studentId: string; page: { cursor?: string | undefined; limit: number } },
): Promise<{ items: AgreementListItem[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const student = await loadVisibleFile(work, request.studentId);
  const rows: AgreementListRow[] = await work.db.serviceAgreement.findMany({
    where: { studentId: student.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: AGREEMENT_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    work.db,
    pageRows.map((row) => row.generatedByMemberId),
  );
  return {
    items: pageRows.map((row) => toListItem(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * One agreement with its text and, once signed, the signed copy's facts.
 *
 * @throws AppError not_found outside scope or for another student's agreement
 */
export async function readAgreement(
  work: StaffFileWork,
  request: { studentId: string; agreementId: string },
): Promise<Agreement> {
  const { db } = work;
  const student = await loadVisibleFile(work, request.studentId);
  const row = await db.serviceAgreement.findFirst({
    where: { id: request.agreementId, studentId: student.id },
    select: {
      ...AGREEMENT_LIST_FIELDS,
      renderedText: true,
      renderedSha256: true,
      signedDocumentId: true,
    },
  });
  if (!row) throw notFound('Agreement', { agreementId: request.agreementId });
  const signed =
    row.signedDocumentId === null
      ? null
      : await db.document.findFirst({
          where: { id: row.signedDocumentId, studentId: student.id, purpose: 'agreement' },
          select: DOCUMENT_VERSION_FIELDS,
        });
  const names = await loadMemberNames(db, [
    row.generatedByMemberId,
    ...(signed ? documentMemberIds(signed) : []),
  ]);
  return {
    ...toListItem(row, names),
    renderedText: row.renderedText,
    renderedSha256: row.renderedSha256,
    signedDocument: signed ? toDocumentVersion(signed, names) : null,
  };
}

async function placeholderValues(
  work: StaffFileWork,
  directory: DirectoryDb,
  studentId: string,
  body: GenerateAgreementBody,
): Promise<Partial<Record<TemplatePlaceholder, string | null>>> {
  const { db, actor } = work;
  const student = await db.student.findUniqueOrThrow({
    where: { id: studentId },
    select: {
      fullName: true,
      phone: true,
      email: true,
      intake: true,
      destinationCountry: true,
      branchId: true,
    },
  });
  const organisation = await directory.organisation.findUnique({
    where: { id: actor.orgId },
    select: { name: true },
  });
  const profile = await db.organisationProfile.findFirst({
    select: { legalName: true, licenceNumber: true },
  });
  const branch = await db.branch.findUnique({
    where: { id: student.branchId },
    select: { name: true, address: true },
  });
  return {
    'organisation.trading_name': organisation?.name ?? null,
    'organisation.legal_name': profile?.legalName ?? null,
    'organisation.licence_number': profile?.licenceNumber ?? null,
    'branch.name': branch?.name ?? null,
    'branch.address': branch?.address ?? null,
    'student.full_name': student.fullName,
    'student.phone': student.phone,
    'student.email': student.email,
    'student.intake': student.intake,
    'student.destination': student.destinationCountry,
    'today.ad': work.now.toISOString().slice(0, DATE_LENGTH),
    'agreement.services': body.services ?? null,
    'agreement.fees': body.fees ?? null,
    'agreement.institutions': body.institutions ?? null,
  };
}

/**
 * Generates a service agreement for the student from the current version of
 * an agreement template. Every placeholder the template uses must have a
 * value: an agreement is never produced with a gap where the regulations ask
 * for a detail. Any draft or sent agreement not yet signed is voided.
 *
 * @throws AppError not_found outside scope or for a template that is not an active agreement template;
 *   invalid_input naming the placeholders without values, or for forbidden wording
 */
export async function generateAgreement(
  work: StaffFileWork,
  directory: DirectoryDb,
  request: { studentId: string; body: GenerateAgreementBody },
): Promise<{ studentId: string; agreementId: string }> {
  const { db, actor } = work;
  const student = await loadVisibleFile(work, request.studentId);
  const template = await db.template.findFirst({
    where: {
      id: request.body.templateId,
      kind: 'agreement',
      OR: [{ archivedAt: { isSet: false } }, { archivedAt: null }],
    },
    select: { id: true, currentVersion: true },
  });
  if (!template) throw notFound('Template', { templateId: request.body.templateId });
  const version = await db.templateVersion.findFirst({
    where: { templateId: template.id, version: template.currentVersion },
    select: { id: true, version: true, body: true },
  });
  if (!version) throw notFound('Template', { templateId: template.id });

  const values = await placeholderValues(work, directory, student.id, request.body);
  const rendered = renderTemplate(version.body, values);
  if (!rendered.ok) {
    throw new AppError('invalid_input', 'Some details the agreement needs are not recorded', {
      issues: rendered.missing.map((placeholder) => ({
        path: `placeholder.${placeholder}`,
        message: 'Not recorded',
      })),
    });
  }
  assertPermittedWording(rendered.text, 'agreement');

  await db.serviceAgreement.updateMany({
    where: { studentId: student.id, status: { in: [...OPEN_STATUSES] } },
    data: { status: 'void', voidedAt: work.now },
  });
  const created = await db.serviceAgreement.create({
    data: {
      orgId: actor.orgId,
      studentId: student.id,
      templateId: template.id,
      templateVersionId: version.id,
      templateVersion: version.version,
      renderedText: rendered.text,
      renderedSha256: createHash(HASH_ALGORITHM).update(rendered.text, 'utf8').digest('hex'),
      generatedByMemberId: work.memberId,
      generatedAt: work.now,
    },
    select: { id: true },
  });
  return { studentId: student.id, agreementId: created.id };
}

/**
 * Records that a person gave the agreement to the student, and how. We send
 * nothing ourselves.
 *
 * @throws AppError not_found outside scope; conflict when the agreement is signed or void
 */
export async function recordAgreementSent(
  work: StaffFileWork,
  request: {
    studentId: string;
    agreementId: string;
    channel: 'in_person' | 'email' | 'whatsapp' | 'other';
  },
): Promise<{ studentId: string; agreementId: string }> {
  const student = await loadVisibleFile(work, request.studentId);
  const agreement = await work.db.serviceAgreement.findFirst({
    where: { id: request.agreementId, studentId: student.id },
    select: { id: true, status: true },
  });
  if (!agreement) throw notFound('Agreement', { agreementId: request.agreementId });
  if (!canMoveAgreement(agreement.status, 'sent')) {
    throw new AppError('conflict', 'This agreement is already signed or void', {
      logContext: { agreementId: agreement.id },
    });
  }
  const moved = await work.db.serviceAgreement.updateMany({
    where: { id: agreement.id, status: agreement.status },
    data: {
      status: 'sent',
      sentAt: work.now,
      sentChannel: request.channel,
      sentRecordedByMemberId: work.memberId,
    },
  });
  if (moved.count !== 1) throw changedMeanwhile('agreement', agreement.id);
  return { studentId: student.id, agreementId: agreement.id };
}
