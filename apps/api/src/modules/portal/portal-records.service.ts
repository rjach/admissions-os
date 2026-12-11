import {
  FEE_CURRENCY,
  STUDENT_STAGES,
  type PortalApplications,
  type PortalHome,
  type PortalNextStep,
  type PortalPayments,
  type PortalPrivacy,
  type PortalPrivacyExport,
  type StudentStage,
} from '@aos/shared';
import type { StudentActor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import type { FieldKey } from '../../platform/field-encryption';
import { listOwnApplications } from '../applications';
import { currentNoticeVersion, findLatestConsent, isCurrent, listConsents } from '../consent';
import { listOwnAgreementSummaries, readOwnChecklist } from '../documents';
import { countInvoicesOutstanding, readActiveSchedule, readOwnFeeRecords } from '../fees';
import { loadMemberNames } from '../members';
import { readPaymentInstructions } from '../organisation';
import { listOwnDataRequests } from './data-requests.service';
import { listOwnMessagesForExport, readStaffMessageSummary } from './portal-messages.service';
import { readOwnProfile } from './portal-profile.service';
import { countWhatsAppHoldings, listWhatsAppMessagesForExport } from './whatsapp-records';

/**
 * What the signed-in student reads about their own record: the home page,
 * payments, applications, the privacy page and the data export. Every
 * function takes the student from the portal session. Each reads through the
 * module that owns the records.
 */

/** The way from onboarding to completed; `withdrawn` is off it. */
const PROGRESS_STAGES: readonly StudentStage[] = STUDENT_STAGES.filter(
  (stage) => stage !== 'withdrawn',
);

/** Released files: what the consultancy holds as documents. */
const HELD_DOCUMENT_STATUSES = ['current', 'superseded'] as const;
const STUDENT_DOCUMENT_PURPOSES = ['checklist', 'agreement'] as const;

async function loadStudent(db: TenantTransaction, studentId: string) {
  const record = await db.student.findUnique({
    where: { id: studentId },
    select: { stage: true, counsellorMemberId: true },
  });
  if (!record) throw notFound('Student', { studentId });
  return record;
}

/**
 * The step a stage is on the way from onboarding to completed, from 1.
 *
 * @returns Null for a withdrawn student
 */
export function progressStep(stage: StudentStage): number | null {
  const index = PROGRESS_STAGES.indexOf(stage);
  return index < 0 ? null : index + 1;
}

function step(kind: PortalNextStep, count: number) {
  return count > 0 ? [{ kind, count }] : [];
}

async function consentStep(db: TenantTransaction, studentId: string) {
  const consent = await findLatestConsent(db, studentId);
  if (!isCurrent(consent)) return step('give_consent', 1);
  return consent.noticeVersion === currentNoticeVersion() ? [] : step('renew_consent', 1);
}

/**
 * The portal's home page: the stage as a step, the counsellor's name, what
 * to do next (from the records, each with a count) and the newest messages
 * from the consultancy.
 *
 * @throws AppError not_found when the student record has gone
 */
export async function readOwnHome(
  db: TenantTransaction,
  student: StudentActor,
): Promise<PortalHome> {
  const { studentId } = student;
  const record = await loadStudent(db, studentId);
  const agreementsToSign = await db.serviceAgreement.count({
    where: { studentId, status: 'sent' },
  });
  const requested = await db.checklistItem.count({
    where: { studentId, inCurrentChecklist: true, status: 'missing' },
  });
  const returned = await db.checklistItem.count({
    where: { studentId, inCurrentChecklist: true, status: 'returned' },
  });
  const invoicesOutstanding = await countInvoicesOutstanding(db, studentId);
  const messages = await readStaffMessageSummary(db, studentId);
  const names = await loadMemberNames(db, [record.counsellorMemberId]);
  return {
    stage: {
      current: record.stage,
      step: progressStep(record.stage),
      of: PROGRESS_STAGES.length,
    },
    counsellorName:
      record.counsellorMemberId === null ? null : (names.get(record.counsellorMemberId) ?? null),
    nextSteps: [
      ...(await consentStep(db, studentId)),
      ...step('sign_agreement', agreementsToSign),
      ...step('upload_documents', requested),
      ...step('replace_returned_documents', returned),
      ...step('pay_invoices', invoicesOutstanding),
      ...step('read_messages', messages.unread),
    ],
    latestMessages: messages.latest,
  };
}

/**
 * The student's invoices, receipts, the active fee schedule and how to pay.
 *
 * @param studentId - From the portal session
 */
export async function readOwnPayments(
  db: TenantTransaction,
  studentId: string,
): Promise<PortalPayments> {
  const records = await readOwnFeeRecords(db, studentId);
  return {
    currency: FEE_CURRENCY,
    invoices: records.invoices,
    receipts: records.receipts,
    schedule: await readActiveSchedule(db),
    paymentInstructions: await readPaymentInstructions(db),
    truncated: records.truncated,
  };
}

/**
 * The student's applications with their visa stage.
 *
 * @param studentId - From the portal session
 */
export async function readOwnApplications(
  db: TenantTransaction,
  studentId: string,
): Promise<PortalApplications> {
  return { items: (await listOwnApplications(db, studentId)).items };
}

/**
 * What the consultancy holds about the student, by category, the consent
 * record, the requests not yet decided, and the decided ones with the
 * consultancy's note.
 *
 * @param studentId - From the portal session
 */
export async function readOwnPrivacy(
  db: TenantTransaction,
  studentId: string,
): Promise<PortalPrivacy> {
  const byStudent = { where: { studentId } };
  const profile = await db.studentProfile.count(byStudent);
  const whatsApp = await countWhatsAppHoldings(db, studentId);
  return {
    held: {
      contact: true,
      profile: profile > 0,
      checklistItems: await db.checklistItem.count({
        where: { studentId, inCurrentChecklist: true },
      }),
      documents: await db.document.count({
        where: {
          studentId,
          purpose: { in: [...STUDENT_DOCUMENT_PURPOSES] },
          status: { in: [...HELD_DOCUMENT_STATUSES] },
        },
      }),
      agreements: await db.serviceAgreement.count(byStudent),
      invoices: await db.invoice.count(byStudent),
      receipts: await db.receipt.count(byStudent),
      applications: await db.application.count(byStudent),
      messages: await db.portalMessage.count(byStudent),
      whatsappConversations: whatsApp.conversations,
      whatsappMessages: whatsApp.messages,
      dataRequests: await db.dataRequest.count(byStudent),
    },
    consent: await findLatestConsent(db, studentId),
    openRequests: (await listOwnDataRequests(db, studentId, 'open')).items,
    decidedRequests: (await listOwnDataRequests(db, studentId, 'decided')).items.map((request) => ({
      id: request.id,
      kind: request.kind,
      status: request.status,
      decisionNote: request.decisionNote,
      decidedAt: request.decidedAt,
    })),
  };
}

/**
 * The student's own data as JSON: contact (date of birth and passport only
 * as recorded or not), the profile with the visa history opened for the
 * student, consents, checklist statuses, agreements (metadata), invoices and
 * receipts, applications, portal and WhatsApp messages, and requests. The route audits it as
 * `privacy.export`. Each list is capped; `truncated` says when one was cut.
 *
 * @throws AppError not_found when the student record has gone
 */
export async function exportOwnData(
  db: TenantTransaction,
  directory: DirectoryDb,
  fieldKey: FieldKey,
  student: StudentActor,
  now: Date,
): Promise<PortalPrivacyExport> {
  const { studentId } = student;
  const own = await readOwnProfile(db, fieldKey, student);
  const organisation = await directory.organisation.findUnique({
    where: { id: student.orgId },
    select: { name: true },
  });
  const checklist = await readOwnChecklist(db, studentId);
  const fees = await readOwnFeeRecords(db, studentId);
  const applications = await listOwnApplications(db, studentId);
  const messages = await listOwnMessagesForExport(db, studentId);
  const whatsappMessages = await listWhatsAppMessagesForExport(db, studentId);
  const requests = await listOwnDataRequests(db, studentId, 'all');
  return {
    studentId,
    exportedAt: now.toISOString(),
    organisationName: organisation?.name ?? '',
    contact: own.contact,
    // A profile exists once the student first saved it.
    profile:
      own.updatedAt === null
        ? null
        : {
            sponsors: own.sponsors,
            education: own.education,
            work: own.work,
            tests: own.tests,
            travel: own.travel,
            visaHistory: own.visaHistory,
            updatedAt: own.updatedAt,
          },
    consents: await listConsents(db, studentId),
    checklist: checklist.items.map((item) => ({ name: item.name, status: item.status })),
    agreements: await listOwnAgreementSummaries(db, studentId),
    invoices: fees.invoices,
    receipts: fees.receipts,
    applications: applications.items,
    messages: messages.items,
    whatsappMessages: whatsappMessages.items,
    dataRequests: requests.items,
    truncated:
      fees.truncated ||
      applications.truncated ||
      messages.truncated ||
      whatsappMessages.truncated ||
      requests.truncated,
  };
}
