import {
  VisaHistoryEntrySchema,
  type PortalProfile,
  type StaffStudentProfile,
  type UpdatePortalProfileBody,
  type VisaHistoryEntry,
} from '@aos/shared';
import * as z from 'zod/mini';
import type { Actor, StudentActor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import { loadVisibleStudent, phoneKey } from '../students';

/**
 * The student profile (Release 1, area 8): the lists the student fills in
 * the portal. Sponsors, education, work, tests and travel are personal and
 * stored as written. Visa history can hold a refusal, so it is sealed with
 * the field key; staff see only that it is recorded until an audited reveal,
 * and the student reads their own.
 */

const PROFILE_MODEL = 'StudentProfile';
const VISA_HISTORY_FIELD = 'visaHistory';

const SealedVisaHistorySchema = z.array(VisaHistoryEntrySchema);

const PROFILE_LIST_FIELDS = {
  sponsors: true,
  education: true,
  work: true,
  tests: true,
  travel: true,
} as const;

type ProfileLists = Pick<PortalProfile, 'sponsors' | 'education' | 'work' | 'tests' | 'travel'>;

interface ProfileRow extends ProfileLists {
  id: string;
  visaHistorySealed: string | null;
  visaHistoryCount: number;
  updatedAt: Date;
}

function sealVisaHistory(fieldKey: FieldKey, orgId: string, entries: VisaHistoryEntry[]): string {
  return sealField(fieldKey, JSON.stringify(entries), {
    orgId,
    model: PROFILE_MODEL,
    field: VISA_HISTORY_FIELD,
  });
}

/**
 * Opens a sealed visa history. Call only on an audited path, or for the
 * student reading their own.
 *
 * @throws Error when the value was altered or sealed for another organisation
 */
export function openVisaHistory(
  fieldKey: FieldKey,
  orgId: string,
  sealed: string | null,
): VisaHistoryEntry[] {
  if (sealed === null) return [];
  const text = openField(fieldKey, sealed, {
    orgId,
    model: PROFILE_MODEL,
    field: VISA_HISTORY_FIELD,
  });
  return z.parse(SealedVisaHistorySchema, JSON.parse(text));
}

/**
 * Loads a student's profile row, or null before the first save.
 *
 * @param studentId - Already checked: from the portal session, or loaded in the person's scope
 */
export async function loadProfileRow(
  db: TenantTransaction,
  studentId: string,
): Promise<ProfileRow | null> {
  return db.studentProfile.findFirst({
    where: { studentId },
    select: {
      id: true,
      ...PROFILE_LIST_FIELDS,
      visaHistorySealed: true,
      visaHistoryCount: true,
      updatedAt: true,
    },
  });
}

function listsOf(row: ProfileLists | null): ProfileLists {
  return {
    sponsors: (row?.sponsors ?? []).map(({ name, relationship, phone }) => ({
      name,
      relationship,
      phone,
    })),
    education: row?.education ?? [],
    work: row?.work ?? [],
    tests: row?.tests ?? [],
    travel: row?.travel ?? [],
  };
}

/**
 * The signed-in student's contact block and profile. Date of birth and
 * passport number are only said to be recorded or not: the portal never
 * shows them. The route audits the read, because it opens the visa history.
 *
 * @param student - From the portal session
 * @throws AppError not_found when the student record has gone
 */
export async function readOwnProfile(
  db: TenantTransaction,
  fieldKey: FieldKey,
  student: StudentActor,
): Promise<PortalProfile> {
  const record = await db.student.findUnique({
    where: { id: student.studentId },
    select: {
      fullName: true,
      phone: true,
      email: true,
      preferredLanguage: true,
      dateOfBirthSealed: true,
      passportNumberSealed: true,
    },
  });
  if (!record) throw notFound('Student', { studentId: student.studentId });
  const profile = await loadProfileRow(db, student.studentId);
  return {
    studentId: student.studentId,
    contact: {
      fullName: record.fullName,
      phone: record.phone,
      email: record.email,
      preferredLanguage: record.preferredLanguage,
      dateOfBirth: { isSet: record.dateOfBirthSealed !== null },
      passportNumber: { isSet: record.passportNumberSealed !== null },
    },
    ...listsOf(profile),
    visaHistory: openVisaHistory(fieldKey, student.orgId, profile?.visaHistorySealed ?? null),
    updatedAt: profile?.updatedAt.toISOString() ?? null,
  };
}

/**
 * Replaces every list of the student's profile with what they sent. The visa
 * history is sealed before it is written; an empty one is stored as unset.
 *
 * @param student - From the portal session
 */
export async function saveOwnProfile(
  db: TenantTransaction,
  fieldKey: FieldKey,
  student: StudentActor,
  body: UpdatePortalProfileBody,
): Promise<{ studentId: string }> {
  const lists = {
    // The key lets a WhatsApp message from a sponsor's number find this student.
    sponsors: body.sponsors.map((sponsor) => ({
      ...sponsor,
      phoneKey: phoneKey(sponsor.phone) || null,
    })),
    education: body.education,
    work: body.work,
    tests: body.tests,
    travel: body.travel,
  };
  const visa = {
    visaHistorySealed:
      body.visaHistory.length === 0
        ? null
        : sealVisaHistory(fieldKey, student.orgId, body.visaHistory),
    visaHistoryCount: body.visaHistory.length,
    updatedByPortalAccountId: student.portalAccountId,
  };
  const existing = await db.studentProfile.findFirst({
    where: { studentId: student.studentId },
    select: { id: true },
  });
  if (existing) {
    await db.studentProfile.update({
      where: { id: existing.id },
      data: {
        sponsors: { set: lists.sponsors },
        education: { set: lists.education },
        work: { set: lists.work },
        tests: { set: lists.tests },
        travel: { set: lists.travel },
        ...visa,
      },
      select: { id: true },
    });
  } else {
    try {
      await db.studentProfile.create({
        data: { orgId: student.orgId, studentId: student.studentId, ...lists, ...visa },
        select: { id: true },
      });
    } catch (error) {
      // Two first saves at once: the unique index on the student lets one through.
      if (isUniqueViolation(error)) {
        throw new AppError('conflict', 'Your profile was saved from another screen. Try again.');
      }
      throw error;
    }
  }
  return { studentId: student.studentId };
}

/**
 * Sets the language the student reads the portal and messages in.
 *
 * @param student - From the portal session
 * @throws AppError not_found when the student record has gone
 */
export async function changeOwnLanguage(
  db: TenantTransaction,
  student: StudentActor,
  preferredLanguage: PortalProfile['contact']['preferredLanguage'],
): Promise<{ studentId: string }> {
  const changed = await db.student.updateMany({
    where: { id: student.studentId },
    data: { preferredLanguage },
  });
  if (changed.count !== 1) throw notFound('Student', { studentId: student.studentId });
  return { studentId: student.studentId };
}

/**
 * The profile on the student record. The visa history is masked: only
 * whether it is recorded and how many entries.
 *
 * @throws AppError not_found outside the person's scope or organisation
 */
export async function readStaffProfile(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  studentId: string,
): Promise<StaffStudentProfile> {
  const visible = await loadVisibleStudent(db, actor, actorMemberId, studentId);
  const profile = await loadProfileRow(db, visible.id);
  return {
    studentId: visible.id,
    ...listsOf(profile),
    visaHistory: {
      isSet: (profile?.visaHistorySealed ?? null) !== null,
      count: profile?.visaHistoryCount ?? 0,
    },
    updatedAt: profile?.updatedAt.toISOString() ?? null,
  };
}

/**
 * The visa history in clear, for staff. The route writes
 * `student_profile.reveal_visa_history` in the same transaction.
 *
 * @throws AppError not_found outside the person's scope or organisation
 */
export async function revealVisaHistory(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  studentId: string,
): Promise<{ studentId: string; visaHistory: VisaHistoryEntry[] }> {
  const visible = await loadVisibleStudent(db, actor, actorMemberId, studentId);
  const profile = await loadProfileRow(db, visible.id);
  return {
    studentId: visible.id,
    visaHistory: openVisaHistory(fieldKey, actor.orgId, profile?.visaHistorySealed ?? null),
  };
}

const PRISMA_UNIQUE_VIOLATION = 'P2002';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}
