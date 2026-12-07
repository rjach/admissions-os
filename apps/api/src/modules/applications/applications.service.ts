import {
  APPLICATION_OPEN_STUDENT_STAGES,
  APPLICATION_STAGE_MACHINE,
  APPLICATION_STAGES,
  canMoveStage,
  DESTINATION_COUNTRIES,
  isProviderGatedMove,
  NOC_GATED_STAGE,
  nextStages,
  type Application,
  type ApplicationBoardQuery,
  type ApplicationListItem,
  type ApplicationStage,
  type ApplicationStageChange,
  type ApplicationStages,
  type CreateApplicationBody,
  type UpdateApplicationBody,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { gatesOf, isoDay, loadOpenProvider, PROVIDER_GATE_FIELDS } from '../providers';
import { assertGatesPassed, assertIdCursor, loadVisibleStudent } from '../students';
import {
  applicationScope,
  loadVisibleApplication,
  type ApplicationWhere,
} from './application-scope';
import { loadNocDocuments, NOC_FIELDS, nocGateRefusal, toNoc } from './noc.service';

/**
 * Applications (`docs/03-workflows.md`, steps 5 and 6). Stages move only
 * through APPLICATION_STAGE_MACHINE, with a conditional write. A person
 * records what happened on the provider's portal; we never submit anything.
 */

const APPLICATION_TRACK = 'application';
const STUDENT_GATES_FOR_APPLICATIONS = ['signed_agreement', 'file_approval'] as const;

/** What a change to an application needs: the transaction, who acts and the time. */
export interface ApplicationWork {
  db: TenantTransaction;
  actor: Actor;
  memberId: string;
  now: Date;
}

type Destination = (typeof DESTINATION_COUNTRIES)[number];

function asDestination(value: string): Destination {
  const known = DESTINATION_COUNTRIES.find((country) => country === value);
  if (!known) throw new Error('Application destination is not a served country');
  return known;
}

const APPLICATION_LIST_FIELDS = {
  id: true,
  studentId: true,
  providerId: true,
  courseName: true,
  intake: true,
  stage: true,
  counsellorMemberId: true,
  stageChangedAt: true,
  updatedAt: true,
} as const;

interface ApplicationListRow {
  id: string;
  studentId: string;
  providerId: string;
  courseName: string;
  intake: string;
  stage: ApplicationStage;
  counsellorMemberId: string | null;
  stageChangedAt: Date;
  updatedAt: Date;
}

interface ListContext {
  students: ReadonlyMap<string, string>;
  providers: ReadonlyMap<string, string>;
  names: MemberNames;
}

/** Student names, provider names and counsellor names for a page, three queries in all. */
async function loadListContext(
  db: TenantTransaction,
  rows: readonly ApplicationListRow[],
  extraMemberIds: readonly (string | null)[] = [],
): Promise<ListContext> {
  const studentIds = [...new Set(rows.map((row) => row.studentId))];
  const providerIds = [...new Set(rows.map((row) => row.providerId))];
  const students =
    studentIds.length === 0
      ? []
      : await db.student.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, fullName: true },
        });
  const providers =
    providerIds.length === 0
      ? []
      : await db.provider.findMany({
          where: { id: { in: providerIds } },
          select: { id: true, name: true },
        });
  const names = await loadMemberNames(db, [
    ...rows.map((row) => row.counsellorMemberId),
    ...extraMemberIds,
  ]);
  return {
    students: new Map(students.map((student) => [student.id, student.fullName])),
    providers: new Map(providers.map((provider) => [provider.id, provider.name])),
    names,
  };
}

function toListItem(row: ApplicationListRow, context: ListContext): ApplicationListItem {
  return {
    id: row.id,
    // Both were loaded through the tenant client for this page; a gap means a corrupted row.
    student: { id: row.studentId, fullName: context.students.get(row.studentId) ?? '' },
    provider: { id: row.providerId, name: context.providers.get(row.providerId) ?? '' },
    courseName: row.courseName,
    intake: row.intake,
    stage: row.stage,
    counsellor: memberRef(context.names, row.counsellorMemberId),
    stageChangedAt: row.stageChangedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface ApplicationPage {
  items: ApplicationListItem[];
  nextCursor: string | null;
}

async function pageOfApplications(
  db: TenantTransaction,
  where: ApplicationWhere[],
  page: { cursor?: string | undefined; limit: number },
): Promise<ApplicationPage> {
  const rows: ApplicationListRow[] = await db.application.findMany({
    where: { AND: [...where, ...(page.cursor ? [{ id: { lt: page.cursor } }] : [])] },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: APPLICATION_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const context = await loadListContext(db, pageRows);
  return {
    items: pageRows.map((row) => toListItem(row, context)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * One page of the board: the applications the person may see, newest first,
 * usually one stage (one column) at a time.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listApplicationBoard(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: ApplicationBoardQuery,
): Promise<ApplicationPage> {
  assertIdCursor(query.cursor);
  return pageOfApplications(
    db,
    [
      applicationScope(actor, actorMemberId),
      {
        ...(query.stage === undefined ? {} : { stage: query.stage }),
        ...(query.providerId === undefined ? {} : { providerId: query.providerId }),
        ...(query.intake === undefined ? {} : { intake: query.intake }),
      },
    ],
    query,
  );
}

/**
 * One student's applications, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listStudentApplications(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { studentId: string; page: { cursor?: string | undefined; limit: number } },
): Promise<ApplicationPage> {
  assertIdCursor(request.page.cursor);
  const student = await loadVisibleStudent(db, actor, actorMemberId, request.studentId);
  return pageOfApplications(db, [{ studentId: student.id }], request.page);
}

/**
 * The board's columns: each application stage with its name from the
 * destination pack and how many applications the person sees in it.
 *
 * @throws Error when the pack is missing or its stages differ from APPLICATION_STAGES
 *   (a deployment fault, caught by the pack test)
 */
export async function listApplicationStages(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { packs: PackLibrary; destinationCountry: Destination },
): Promise<ApplicationStages> {
  const pack = request.packs.countries.get(request.destinationCountry.toLowerCase());
  if (!pack) throw new Error(`No pack for destination ${request.destinationCountry}`);
  const packStages = new Map(
    pack.stages
      .filter((stage) => stage.track === APPLICATION_TRACK)
      .map((stage) => [stage.code, stage]),
  );
  const groups = await db.application.groupBy({
    by: ['stage'],
    // Spread, not AND: Prisma's groupBy types lose the result shape with a typed AND list.
    // The scope never sets destinationCountry, so nothing is overwritten.
    where: {
      ...applicationScope(actor, actorMemberId),
      destinationCountry: request.destinationCountry,
    },
    _count: { _all: true },
  });
  const counts = new Map<ApplicationStage, number>();
  for (const group of groups) counts.set(group.stage, group._count._all);
  const { manifest } = pack;
  return {
    destinationCountry: request.destinationCountry,
    pack: {
      code: manifest.code,
      version: manifest.version,
      status: manifest.status,
      nextReview: manifest.next_review,
    },
    stages: APPLICATION_STAGES.map((code) => {
      const stage = packStages.get(code);
      if (!stage) throw new Error(`Pack ${manifest.code} has no application stage ${code}`);
      return {
        code,
        name: stage.name_en,
        sideState: stage.side_state ?? false,
        count: counts.get(code) ?? 0,
      };
    }),
  };
}

/**
 * One application with the moves the person may make and the provider gates
 * closed today.
 *
 * @throws AppError not_found outside scope or in another organisation
 */
export async function readApplication(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { applicationId: string; now: Date },
): Promise<Application> {
  const visible = await loadVisibleApplication(db, actor, actorMemberId, request.applicationId);
  const row = await db.application.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      ...APPLICATION_LIST_FIELDS,
      destinationCountry: true,
      courseCode: true,
      externalReference: true,
      branchId: true,
      documentationOfficerMemberId: true,
      createdByMemberId: true,
      createdAt: true,
      ...NOC_FIELDS,
    },
  });
  const provider = await db.provider.findUniqueOrThrow({
    where: { id: row.providerId },
    select: PROVIDER_GATE_FIELDS,
  });
  const context = await loadListContext(
    db,
    [row],
    [row.documentationOfficerMemberId, row.createdByMemberId, row.nocRecordedByMemberId],
  );
  const visaCase = await db.visaCase.findFirst({
    where: { applicationId: row.id },
    select: { id: true },
  });
  return {
    ...toListItem(row, context),
    destinationCountry: asDestination(row.destinationCountry),
    courseCode: row.courseCode,
    externalReference: row.externalReference,
    branchId: row.branchId,
    documentationOfficer: memberRef(context.names, row.documentationOfficerMemberId),
    createdBy: memberRef(context.names, row.createdByMemberId),
    createdAt: row.createdAt.toISOString(),
    nextStages: nextStages(APPLICATION_STAGE_MACHINE, row.stage, actor.role),
    providerGates: gatesOf(provider, isoDay(request.now)),
    noc: toNoc(row, context.names),
    nocDocuments: await loadNocDocuments(db, row.studentId),
    visaCaseId: visaCase?.id ?? null,
  };
}

function assertStudentOpenForApplications(studentId: string, stage: string): void {
  if (APPLICATION_OPEN_STUDENT_STAGES.some((open) => open === stage)) return;
  throw new AppError('conflict', 'This student is not at a stage that takes applications', {
    issues: [{ path: 'student_stage', message: stage }],
    logContext: { studentId },
  });
}

/**
 * Creates an application in `preparing`. Three checks first, each refused
 * with the codes still open: the student is at the applications or enrolment
 * stage; their agreement is signed and their file approval still counts
 * (the student gates); and the provider gate is open.
 *
 * @throws AppError not_found for a student outside scope or a provider not in this organisation;
 *   conflict naming the student stage, student gates or provider gates not passed
 */
export async function createApplication(
  work: ApplicationWork,
  request: { studentId: string; body: CreateApplicationBody },
): Promise<{ applicationId: string; studentId: string }> {
  const { db, actor } = work;
  const { body } = request;
  const student = await loadVisibleStudent(db, actor, work.memberId, request.studentId);
  assertStudentOpenForApplications(student.id, student.stage);
  await assertGatesPassed(db, student.id, STUDENT_GATES_FOR_APPLICATIONS);
  const provider = await loadOpenProvider(db, body.providerId, work.now);
  const scope = await db.student.findUniqueOrThrow({
    where: { id: student.id },
    select: { counsellorMemberId: true, documentationOfficerMemberId: true },
  });
  const created = await db.application.create({
    data: {
      orgId: actor.orgId,
      studentId: student.id,
      providerId: provider.id,
      destinationCountry: provider.destinationCountry,
      courseName: body.courseName,
      courseCode: body.courseCode ?? null,
      intake: body.intake,
      stage: 'preparing',
      stageChangedAt: work.now,
      externalReference: null,
      branchId: student.branchId,
      counsellorMemberId: scope.counsellorMemberId,
      documentationOfficerMemberId: scope.documentationOfficerMemberId,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  await db.applicationStageChange.create({
    data: {
      orgId: actor.orgId,
      applicationId: created.id,
      studentId: student.id,
      fromStage: null,
      toStage: 'preparing',
      changedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { applicationId: created.id, studentId: student.id };
}

/**
 * Changes the course, intake or the provider's reference for an application.
 *
 * @throws AppError not_found outside scope
 */
export async function updateApplication(
  work: ApplicationWork,
  request: { applicationId: string; body: UpdateApplicationBody },
): Promise<{ applicationId: string; studentId: string }> {
  const { db } = work;
  const application = await loadVisibleApplication(
    db,
    work.actor,
    work.memberId,
    request.applicationId,
  );
  const { body } = request;
  await db.application.update({
    where: { id: application.id },
    data: {
      courseName: body.courseName,
      courseCode: body.courseCode,
      intake: body.intake,
      externalReference: body.externalReference,
    },
    select: { id: true },
  });
  return { applicationId: application.id, studentId: application.studentId };
}

/**
 * Moves an application to another stage, through APPLICATION_STAGE_MACHINE
 * only, and records the move. Recording a submission checks the provider gate
 * again; recording the deposit needs an issued NOC. The write is conditional on the stage read, so two people moving the
 * same application at once cannot both succeed.
 *
 * @throws AppError not_found outside scope; forbidden for a move the table does not give the
 *   role; conflict for a closed provider gate, a NOC not issued, or a stage changed meanwhile
 */
export async function changeApplicationStage(
  work: ApplicationWork,
  request: { applicationId: string; stage: ApplicationStage },
): Promise<{ applicationId: string; studentId: string }> {
  const { db, actor } = work;
  const application = await loadVisibleApplication(db, actor, work.memberId, request.applicationId);
  if (!canMoveStage(APPLICATION_STAGE_MACHINE, application.stage, request.stage, actor.role)) {
    throw new AppError('forbidden', 'This stage change is not allowed', {
      logContext: { applicationId: application.id, from: application.stage, to: request.stage },
    });
  }
  if (isProviderGatedMove(application.stage, request.stage)) {
    await loadOpenProvider(db, application.providerId, work.now);
  }
  const nocGated = request.stage === NOC_GATED_STAGE;
  if (nocGated) await assertNocIssued(db, application.id);
  const moved = await db.application.updateMany({
    // The NOC condition rides on the same write, so a NOC taken back meanwhile cannot slip past.
    where: {
      id: application.id,
      stage: application.stage,
      ...(nocGated ? { nocStatus: 'issued' as const } : {}),
    },
    data: { stage: request.stage, stageChangedAt: work.now },
  });
  if (moved.count !== 1) {
    throw new AppError(
      'conflict',
      'This application’s stage changed meanwhile. Reload and try again',
      {
        logContext: { applicationId: application.id },
      },
    );
  }
  await db.applicationStageChange.create({
    data: {
      orgId: actor.orgId,
      applicationId: application.id,
      studentId: application.studentId,
      fromStage: application.stage,
      toStage: request.stage,
      changedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { applicationId: application.id, studentId: application.studentId };
}

/**
 * The NOC gate (`np.noc-before-payment`): the deposit goes to the provider
 * by bank only after the NOC is issued.
 *
 * @throws AppError conflict naming the gate and the pack rule
 */
async function assertNocIssued(db: TenantTransaction, applicationId: string): Promise<void> {
  const row = await db.application.findUniqueOrThrow({
    where: { id: applicationId },
    select: { nocStatus: true },
  });
  if (row.nocStatus !== 'issued') throw nocGateRefusal(applicationId);
}

/**
 * An application's stage changes, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listApplicationHistory(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { applicationId: string; page: { cursor?: string | undefined; limit: number } },
): Promise<{ items: ApplicationStageChange[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const application = await loadVisibleApplication(db, actor, actorMemberId, request.applicationId);
  const rows = await db.applicationStageChange.findMany({
    where: { applicationId: application.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: { id: true, fromStage: true, toStage: true, changedByMemberId: true, createdAt: true },
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.changedByMemberId),
  );
  return {
    items: pageRows.map((row) => ({
      id: row.id,
      from: row.fromStage,
      to: row.toStage,
      changedBy: memberRef(names, row.changedByMemberId),
      at: row.createdAt.toISOString(),
    })),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
