import {
  can,
  canMoveStage,
  GRIEVANCE_STATUS_MACHINE,
  nextStages,
  utcDateOf,
  type GrievanceStatus,
  type PageQuery,
} from '@aos/shared';
import { type z } from 'zod';
import type { CreateGrievanceBodySchema } from '@aos/shared';
import { AppError, notFound } from '../../platform/errors';
import { loadActiveMember, loadMemberNames, memberRef } from '../members';
import { assertIdCursor, loadVisibleStudent } from '../students';
import {
  assertNotFuture,
  changedMeanwhile,
  isBranchInScope,
  OPEN_BRANCH,
  pageFrom,
  type ComplianceWork,
} from './compliance-work';

/**
 * The grievance register (`np.grievance`). Anyone on staff records a
 * complaint. Managers read and manage those of their offices (the owner, all);
 * the person assigned reads theirs and adds steps. Steps are append-only.
 * Status moves only through GRIEVANCE_STATUS_MACHINE.
 */

type CreateGrievanceBody = z.infer<typeof CreateGrievanceBodySchema>;

/** The grievances a person may read: the managers' offices, and those assigned to them. */
function readScope(work: ComplianceWork) {
  const mine = { assignedMemberId: work.memberId };
  if (!can(work.actor.role, 'grievance.read')) return mine;
  if (work.actor.role === 'owner') return {};
  return { OR: [{ branchId: { in: [...work.actor.branchIds] } }, mine] };
}

/** The grievances a manager may change: those of their offices (the owner, all). */
function manageScope(work: ComplianceWork) {
  if (!can(work.actor.role, 'grievance.manage')) return { id: { in: [] as string[] } };
  if (work.actor.role === 'owner') return {};
  return { branchId: { in: [...work.actor.branchIds] } };
}

const GRIEVANCE_FIELDS = {
  id: true,
  receivedOn: true,
  channel: true,
  branchId: true,
  status: true,
  assignedMemberId: true,
  createdAt: true,
} as const;

const GRIEVANCE_DETAIL_FIELDS = {
  ...GRIEVANCE_FIELDS,
  studentId: true,
  complainantName: true,
  complainantContact: true,
  summary: true,
  resolution: true,
  resolvedOn: true,
  resolvedByMemberId: true,
  recordedByMemberId: true,
} as const;

async function branchNames(work: ComplianceWork, branchIds: readonly string[]) {
  const unique = [...new Set(branchIds)];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await work.db.branch.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((row) => [row.id, row.name]));
}

/**
 * Records a complaint. The office must be open and one of the recorder's
 * (any office for the owner). A student complainant must be one the recorder
 * may see; otherwise record a name and a contact.
 *
 * @throws AppError not_found for an office, student or assignee outside reach;
 *   invalid_input for a received date in the future
 */
export async function createGrievance(
  work: ComplianceWork,
  body: CreateGrievanceBody,
): Promise<{ grievanceId: string }> {
  assertNotFuture(body.receivedOn, utcDateOf(work.now), 'body.receivedOn');
  if (!isBranchInScope(work.actor, body.branchId)) throw notFound('Branch');
  const branch = await work.db.branch.findFirst({
    where: { id: body.branchId, ...OPEN_BRANCH },
    select: { id: true },
  });
  if (!branch) throw notFound('Branch');
  const { complainant } = body;
  const studentId =
    'studentId' in complainant
      ? (await loadVisibleStudent(work.db, work.actor, work.memberId, complainant.studentId)).id
      : null;
  const assignee = body.assignedMemberId
    ? (await loadActiveMember(work.db, body.assignedMemberId)).id
    : null;
  const grievance = await work.db.grievance.create({
    data: {
      orgId: work.actor.orgId,
      branchId: branch.id,
      receivedOn: body.receivedOn,
      channel: body.channel,
      studentId,
      complainantName: 'name' in complainant ? complainant.name : null,
      complainantContact: 'contact' in complainant ? complainant.contact : null,
      summary: body.summary,
      assignedMemberId: assignee,
      status: 'open',
      statusChangedAt: work.now,
      recordedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  if (assignee) {
    await addStep(work, grievance.id, { kind: 'assignment', assignedMemberId: assignee });
  }
  return { grievanceId: grievance.id };
}

/**
 * Records a complaint the student raised in the student portal: channel
 * `portal`, the student as complainant, received today, at the student's
 * office, open and unassigned. Managers of that office see it in the register.
 *
 * @param complainant - The student from the portal session, never from input
 * @param summary - What the student wrote
 * @throws AppError not_found when the student record has gone
 */
export async function recordPortalComplaint(
  db: ComplianceWork['db'],
  complainant: { orgId: string; studentId: string; portalAccountId: string },
  summary: string,
  now: Date,
): Promise<{ grievanceId: string }> {
  const student = await db.student.findUnique({
    where: { id: complainant.studentId },
    select: { id: true, branchId: true },
  });
  if (!student) throw notFound('Student', { studentId: complainant.studentId });
  const grievance = await db.grievance.create({
    data: {
      orgId: complainant.orgId,
      branchId: student.branchId,
      receivedOn: utcDateOf(now),
      channel: 'portal',
      studentId: student.id,
      complainantName: null,
      complainantContact: null,
      summary,
      assignedMemberId: null,
      status: 'open',
      statusChangedAt: now,
      recordedByMemberId: null,
      recordedByPortalAccountId: complainant.portalAccountId,
    },
    select: { id: true },
  });
  return { grievanceId: grievance.id };
}

async function addStep(
  work: ComplianceWork,
  grievanceId: string,
  step: {
    kind: 'note' | 'status_change' | 'assignment' | 'resolution';
    text?: string | null;
    fromStatus?: GrievanceStatus;
    toStatus?: GrievanceStatus;
    assignedMemberId?: string;
  },
): Promise<void> {
  await work.db.grievanceStep.create({
    data: {
      orgId: work.actor.orgId,
      grievanceId,
      kind: step.kind,
      text: step.text ?? null,
      fromStatus: step.fromStatus ?? null,
      toStatus: step.toStatus ?? null,
      assignedMemberId: step.assignedMemberId ?? null,
      byMemberId: work.memberId,
    },
    select: { id: true },
  });
}

/**
 * One page of the register, newest first, in the person's read scope.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listGrievances(
  work: ComplianceWork,
  query: PageQuery & { status?: GrievanceStatus | undefined },
) {
  assertIdCursor(query.cursor);
  const rows = await work.db.grievance.findMany({
    where: {
      AND: [
        readScope(work),
        query.status ? { status: query.status } : {},
        query.cursor ? { id: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: GRIEVANCE_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const [names, branches] = await Promise.all([
    loadMemberNames(
      work.db,
      pageRows.map((row) => row.assignedMemberId),
    ),
    branchNames(
      work,
      pageRows.map((row) => row.branchId),
    ),
  ]);
  return pageFrom(rows, query.limit, (row) => ({
    id: row.id,
    receivedOn: row.receivedOn,
    channel: row.channel,
    branch: { id: row.branchId, name: branches.get(row.branchId) ?? '' },
    status: row.status,
    assignee: memberRef(names, row.assignedMemberId),
    createdAt: row.createdAt.toISOString(),
  }));
}

async function loadReadable(work: ComplianceWork, grievanceId: string) {
  const grievance = await work.db.grievance.findFirst({
    where: { AND: [{ id: grievanceId }, readScope(work)] },
    select: GRIEVANCE_DETAIL_FIELDS,
  });
  if (!grievance) throw notFound('Grievance', { grievanceId });
  return grievance;
}

async function loadManageable(work: ComplianceWork, grievanceId: string) {
  const grievance = await work.db.grievance.findFirst({
    where: { AND: [{ id: grievanceId }, manageScope(work)] },
    select: { id: true, status: true, receivedOn: true },
  });
  if (!grievance) throw notFound('Grievance', { grievanceId });
  return grievance;
}

/**
 * One grievance. A student complainant is named by ID only.
 *
 * @throws AppError not_found outside the person's read scope
 */
export async function readGrievance(work: ComplianceWork, grievanceId: string) {
  const row = await loadReadable(work, grievanceId);
  const [names, branches] = await Promise.all([
    loadMemberNames(work.db, [
      row.assignedMemberId,
      row.resolvedByMemberId,
      row.recordedByMemberId,
    ]),
    branchNames(work, [row.branchId]),
  ]);
  return {
    id: row.id,
    receivedOn: row.receivedOn,
    channel: row.channel,
    branch: { id: row.branchId, name: branches.get(row.branchId) ?? '' },
    status: row.status,
    assignee: memberRef(names, row.assignedMemberId),
    createdAt: row.createdAt.toISOString(),
    student: row.studentId ? { id: row.studentId } : null,
    complainantName: row.complainantName,
    complainantContact: row.complainantContact,
    summary: row.summary,
    resolution: row.resolution,
    resolvedOn: row.resolvedOn,
    resolvedBy: memberRef(names, row.resolvedByMemberId),
    recordedBy: memberRef(names, row.recordedByMemberId),
    nextStatuses: can(work.actor.role, 'grievance.manage')
      ? nextStages(GRIEVANCE_STATUS_MACHINE, row.status, work.actor.role)
      : [],
  };
}

/**
 * The steps of one grievance, oldest first.
 *
 * @throws AppError not_found outside read scope; invalid_input for a bad cursor
 */
export async function listGrievanceSteps(
  work: ComplianceWork,
  grievanceId: string,
  page: PageQuery,
) {
  assertIdCursor(page.cursor);
  const grievance = await loadReadable(work, grievanceId);
  const rows = await work.db.grievanceStep.findMany({
    where: { grievanceId: grievance.id, ...(page.cursor ? { id: { gt: page.cursor } } : {}) },
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: {
      id: true,
      kind: true,
      text: true,
      fromStatus: true,
      toStatus: true,
      assignedMemberId: true,
      byMemberId: true,
      createdAt: true,
    },
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    work.db,
    pageRows.flatMap((row) => [row.assignedMemberId, row.byMemberId]),
  );
  return pageFrom(rows, page.limit, (row) => ({
    id: row.id,
    kind: row.kind,
    text: row.text,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    assignee: memberRef(names, row.assignedMemberId),
    by: memberRef(names, row.byMemberId),
    createdAt: row.createdAt.toISOString(),
  }));
}

function assertNotClosed(grievance: { id: string; status: GrievanceStatus }): void {
  if (grievance.status === 'closed') {
    throw new AppError('conflict', 'This grievance is closed', {
      logContext: { grievanceId: grievance.id },
    });
  }
}

/**
 * Adds a note to a grievance the person may read: a manager's, or one
 * assigned to them.
 *
 * @throws AppError not_found outside read scope; conflict when closed
 */
export async function addGrievanceNote(
  work: ComplianceWork,
  grievanceId: string,
  text: string,
): Promise<{ grievanceId: string }> {
  const grievance = await loadReadable(work, grievanceId);
  assertNotClosed(grievance);
  await addStep(work, grievance.id, { kind: 'note', text });
  return { grievanceId: grievance.id };
}

/**
 * Gives a grievance to a colleague.
 *
 * @throws AppError not_found outside manage scope or for an inactive member; conflict when closed
 */
export async function assignGrievance(
  work: ComplianceWork,
  grievanceId: string,
  memberId: string,
): Promise<{ grievanceId: string }> {
  const grievance = await loadManageable(work, grievanceId);
  assertNotClosed(grievance);
  const member = await loadActiveMember(work.db, memberId);
  const updated = await work.db.grievance.updateMany({
    where: { id: grievance.id, status: grievance.status },
    data: { assignedMemberId: member.id },
  });
  if (updated.count !== 1) throw changedMeanwhile('grievance', grievance.id);
  await addStep(work, grievance.id, { kind: 'assignment', assignedMemberId: member.id });
  return { grievanceId: grievance.id };
}

function assertMove(
  work: ComplianceWork,
  grievance: { id: string; status: GrievanceStatus },
  to: GrievanceStatus,
) {
  if (!canMoveStage(GRIEVANCE_STATUS_MACHINE, grievance.status, to, work.actor.role)) {
    throw new AppError('conflict', 'This grievance cannot move to that status', {
      issues: [{ path: 'status', message: `${grievance.status}_to_${to}` }],
      logContext: { grievanceId: grievance.id },
    });
  }
}

async function moveStatus(
  work: ComplianceWork,
  grievance: { id: string; status: GrievanceStatus },
  to: GrievanceStatus,
  data: Record<string, unknown>,
): Promise<void> {
  const updated = await work.db.grievance.updateMany({
    where: { id: grievance.id, status: grievance.status },
    data: { ...data, status: to, statusChangedAt: work.now },
  });
  if (updated.count !== 1) throw changedMeanwhile('grievance', grievance.id);
}

/**
 * Moves a grievance to in progress or closed, with an optional note.
 *
 * @throws AppError not_found outside manage scope; conflict for a move the machine refuses
 */
export async function changeGrievanceStatus(
  work: ComplianceWork,
  grievanceId: string,
  body: { status: 'in_progress' | 'closed'; note?: string | undefined },
): Promise<{ grievanceId: string }> {
  const grievance = await loadManageable(work, grievanceId);
  assertMove(work, grievance, body.status);
  await moveStatus(work, grievance, body.status, {});
  await addStep(work, grievance.id, {
    kind: 'status_change',
    text: body.note ?? null,
    fromStatus: grievance.status,
    toStatus: body.status,
  });
  return { grievanceId: grievance.id };
}

/**
 * Records how a grievance was resolved.
 *
 * @throws AppError not_found outside manage scope; conflict for a move the machine refuses;
 *   invalid_input for a date in the future or before it was received
 */
export async function resolveGrievance(
  work: ComplianceWork,
  grievanceId: string,
  body: { resolution: string; resolvedOn: string },
): Promise<{ grievanceId: string }> {
  const grievance = await loadManageable(work, grievanceId);
  assertMove(work, grievance, 'resolved');
  assertNotFuture(body.resolvedOn, utcDateOf(work.now), 'body.resolvedOn');
  if (body.resolvedOn < grievance.receivedOn) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'body.resolvedOn', message: 'Resolved before it was received' }],
    });
  }
  await moveStatus(work, grievance, 'resolved', {
    resolution: body.resolution,
    resolvedOn: body.resolvedOn,
    resolvedByMemberId: work.memberId,
  });
  await addStep(work, grievance.id, {
    kind: 'resolution',
    fromStatus: grievance.status,
    toStatus: 'resolved',
  });
  return { grievanceId: grievance.id };
}
