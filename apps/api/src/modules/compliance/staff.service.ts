import { CLOSED_STUDENT_STAGES, type PageQuery, type QualificationBody } from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor } from '../students';
import { isMemberInScope, pageFrom, unset, type ComplianceWork } from './compliance-work';

/**
 * The staff qualification register (`np.counsellor`): per colleague, degrees
 * and counselling trainings, each with optional certificate files. A
 * counsellor with students and no record is flagged on the board and beside
 * their name in the counsellor picker; nothing is blocked.
 */

const QUALIFICATION_FIELDS = {
  id: true,
  memberId: true,
  kind: true,
  name: true,
  institution: true,
  provider: true,
  year: true,
  completedOn: true,
  recordedByMemberId: true,
  createdAt: true,
} as const;

interface QualificationRow {
  id: string;
  memberId: string;
  kind: 'degree' | 'training';
  name: string;
  institution: string | null;
  provider: string | null;
  year: number | null;
  completedOn: string | null;
  recordedByMemberId: string;
  createdAt: Date;
}

function toQualification(row: QualificationRow, names: MemberNames) {
  const { recordedByMemberId, ...fields } = row;
  return {
    ...fields,
    recordedBy: memberRef(names, recordedByMemberId),
    createdAt: row.createdAt.toISOString(),
  };
}

/** The stored fields of a degree or a training; the other kind's fields are cleared. */
function qualificationFields(body: QualificationBody) {
  return body.kind === 'degree'
    ? {
        kind: body.kind,
        name: body.name,
        institution: body.institution,
        year: body.year,
        provider: null,
        completedOn: null,
      }
    : {
        kind: body.kind,
        name: body.name,
        provider: body.provider,
        completedOn: body.completedOn,
        institution: null,
        year: null,
      };
}

/**
 * Active students each colleague counsels, in one query.
 *
 * @param memberIds - Bounded by the caller
 */
async function activeStudentCounts(
  db: TenantTransaction,
  memberIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  if (memberIds.length === 0) return new Map();
  const groups = await db.student.groupBy({
    by: ['counsellorMemberId'],
    where: {
      counsellorMemberId: { in: [...memberIds] },
      stage: { notIn: [...CLOSED_STUDENT_STAGES] },
    },
    _count: { _all: true },
  });
  return new Map(
    groups.flatMap((group) =>
      group.counsellorMemberId === null ? [] : [[group.counsellorMemberId, group._count._all]],
    ),
  );
}

/**
 * One page of active colleagues in the person's scope with their records:
 * everyone for the owner, colleagues sharing an office for a branch manager.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listStaffRegister(work: ComplianceWork, page: PageQuery) {
  assertIdCursor(page.cursor);
  const scope =
    work.actor.role === 'owner' ? {} : { branchIds: { hasSome: [...work.actor.branchIds] } };
  const members = await work.db.membership.findMany({
    where: { status: 'active', ...scope, ...(page.cursor ? { id: { gt: page.cursor } } : {}) },
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: { id: true, displayName: true, role: true, branchIds: true },
  });
  const memberIds = members.slice(0, page.limit).map((member) => member.id);
  const [qualifications, counts] = await Promise.all([
    work.db.staffQualification.findMany({
      where: { AND: [{ memberId: { in: memberIds } }, unset('removedAt')] },
      orderBy: { id: 'asc' },
      select: QUALIFICATION_FIELDS,
    }),
    activeStudentCounts(work.db, memberIds),
  ]);
  const names = await loadMemberNames(
    work.db,
    qualifications.map((row) => row.recordedByMemberId),
  );
  return pageFrom(members, page.limit, (member) => ({
    member: { id: member.id, name: member.displayName },
    role: member.role,
    branchIds: member.branchIds,
    qualifications: qualifications
      .filter((row) => row.memberId === member.id)
      .map((row) => toQualification(row, names)),
    activeStudentCount: counts.get(member.id) ?? 0,
  }));
}

/**
 * Loads an active colleague in the person's staff scope.
 *
 * @throws AppError not_found
 */
async function loadScopedMember(work: ComplianceWork, memberId: string): Promise<string> {
  const member = await work.db.membership.findUnique({
    where: { id: memberId },
    select: { id: true, status: true, branchIds: true },
  });
  if (member?.status !== 'active' || !isMemberInScope(work.actor, member.branchIds)) {
    throw notFound('Member', { memberId });
  }
  return member.id;
}

/**
 * Loads a qualification that is not removed, of a colleague in scope.
 *
 * @throws AppError not_found
 */
export async function loadScopedQualification(
  work: ComplianceWork,
  qualificationId: string,
): Promise<{ id: string; memberId: string }> {
  const qualification = await work.db.staffQualification.findFirst({
    where: { AND: [{ id: qualificationId }, unset('removedAt')] },
    select: { id: true, memberId: true },
  });
  if (!qualification) throw notFound('Qualification', { qualificationId });
  const member = await work.db.membership.findUnique({
    where: { id: qualification.memberId },
    select: { branchIds: true },
  });
  if (!member || !isMemberInScope(work.actor, member.branchIds)) {
    throw notFound('Qualification', { qualificationId });
  }
  return qualification;
}

/**
 * Adds a degree or training to a colleague's record.
 *
 * @throws AppError not_found for a colleague outside scope or not active
 */
export async function addQualification(
  work: ComplianceWork,
  memberId: string,
  body: QualificationBody,
): Promise<{ qualificationId: string }> {
  const member = await loadScopedMember(work, memberId);
  const created = await work.db.staffQualification.create({
    data: {
      orgId: work.actor.orgId,
      memberId: member,
      ...qualificationFields(body),
      recordedByMemberId: work.memberId,
      removedAt: null,
    },
    select: { id: true },
  });
  return { qualificationId: created.id };
}

/**
 * Replaces a qualification's details.
 *
 * @throws AppError not_found outside scope or for a removed record
 */
export async function updateQualification(
  work: ComplianceWork,
  qualificationId: string,
  body: QualificationBody,
): Promise<{ qualificationId: string }> {
  const qualification = await loadScopedQualification(work, qualificationId);
  await work.db.staffQualification.update({
    where: { id: qualification.id },
    data: { ...qualificationFields(body), updatedByMemberId: work.memberId },
    select: { id: true },
  });
  return { qualificationId: qualification.id };
}

/**
 * Removes a qualification from the register. The record is kept with the
 * time and the person; its files stay with it.
 *
 * @throws AppError not_found outside scope or when already removed
 */
export async function removeQualification(
  work: ComplianceWork,
  qualificationId: string,
): Promise<{ qualificationId: string }> {
  const qualification = await loadScopedQualification(work, qualificationId);
  await work.db.staffQualification.update({
    where: { id: qualification.id },
    data: { removedAt: work.now, removedByMemberId: work.memberId },
    select: { id: true },
  });
  return { qualificationId: qualification.id };
}
