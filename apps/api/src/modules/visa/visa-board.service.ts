import {
  type DESTINATION_COUNTRIES,
  VISA_STAGES,
  type VisaBoardQuery,
  type VisaCaseListItem,
  type VisaStage,
  type VisaStageChange,
  type VisaStages,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor } from '../students';
import { loadVisibleVisaCase, visaCaseScope, type VisaCaseWhere } from './visa-scope';
import { destinationPack } from './visa-work';

/**
 * The visa board (`/visa`): its columns with counts, one page of a column,
 * and one case's stage history. Lists read the copy of the student's scope
 * on each case, so every list is an indexed query.
 */

const VISA_TRACK = 'visa';

type Destination = (typeof DESTINATION_COUNTRIES)[number];

export const VISA_LIST_FIELDS = {
  id: true,
  studentId: true,
  applicationId: true,
  stage: true,
  counsellorMemberId: true,
  documentationOfficerMemberId: true,
  furtherInformationDueOn: true,
  stageChangedAt: true,
  updatedAt: true,
} as const;

export interface VisaListRow {
  id: string;
  studentId: string;
  applicationId: string;
  stage: VisaStage;
  counsellorMemberId: string | null;
  documentationOfficerMemberId: string | null;
  furtherInformationDueOn: string | null;
  stageChangedAt: Date;
  updatedAt: Date;
}

export interface ListContext {
  students: ReadonlyMap<string, string>;
  applications: ReadonlyMap<string, { courseName: string; intake: string; providerId: string }>;
  providers: ReadonlyMap<string, string>;
  names: MemberNames;
}

/** Student, application, provider and member names for a page: four queries in all. */
export async function loadListContext(
  db: TenantTransaction,
  rows: readonly VisaListRow[],
  extraMemberIds: readonly (string | null)[] = [],
): Promise<ListContext> {
  const studentIds = [...new Set(rows.map((row) => row.studentId))];
  const applicationIds = [...new Set(rows.map((row) => row.applicationId))];
  const students =
    studentIds.length === 0
      ? []
      : await db.student.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, fullName: true },
        });
  const applications =
    applicationIds.length === 0
      ? []
      : await db.application.findMany({
          where: { id: { in: applicationIds } },
          select: { id: true, courseName: true, intake: true, providerId: true },
        });
  const providerIds = [...new Set(applications.map((application) => application.providerId))];
  const providers =
    providerIds.length === 0
      ? []
      : await db.provider.findMany({
          where: { id: { in: providerIds } },
          select: { id: true, name: true },
        });
  const names = await loadMemberNames(db, [
    ...rows.flatMap((row) => [row.counsellorMemberId, row.documentationOfficerMemberId]),
    ...extraMemberIds,
  ]);
  return {
    students: new Map(students.map((student) => [student.id, student.fullName])),
    applications: new Map(applications.map((application) => [application.id, application])),
    providers: new Map(providers.map((provider) => [provider.id, provider.name])),
    names,
  };
}

export function toListItem(row: VisaListRow, context: ListContext): VisaCaseListItem {
  // All were loaded through the tenant client for this page; a gap means a corrupted row.
  const application = context.applications.get(row.applicationId);
  const providerId = application?.providerId ?? '';
  return {
    id: row.id,
    student: { id: row.studentId, fullName: context.students.get(row.studentId) ?? '' },
    application: {
      id: row.applicationId,
      courseName: application?.courseName ?? '',
      intake: application?.intake ?? '',
    },
    provider: { id: providerId, name: context.providers.get(providerId) ?? '' },
    stage: row.stage,
    counsellor: memberRef(context.names, row.counsellorMemberId),
    documentationOfficer: memberRef(context.names, row.documentationOfficerMemberId),
    // The stored deadline outlives the request; a card shows it only while a reply is due.
    furtherInformationDueOn:
      row.stage === 'further_information_requested' ? row.furtherInformationDueOn : null,
    stageChangedAt: row.stageChangedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * One page of the visa board: the cases the person may see, newest first,
 * usually one stage (one column) at a time, or one student's cases.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listVisaBoard(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: VisaBoardQuery,
): Promise<{ items: VisaCaseListItem[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const where: VisaCaseWhere[] = [
    visaCaseScope(actor, actorMemberId),
    query.stage === undefined ? {} : { stage: query.stage },
    query.cursor === undefined ? {} : { id: { lt: query.cursor } },
    // One student's cases (the student record's Visa tab). The scope above still applies.
    ...(query.studentId === undefined ? [] : [{ studentId: query.studentId }]),
  ];
  const rows: VisaListRow[] = await db.visaCase.findMany({
    where: { AND: where },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: VISA_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const context = await loadListContext(db, pageRows);
  return {
    items: pageRows.map((row) => toListItem(row, context)),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * The board's columns: each visa stage with its name from the destination
 * pack and how many cases the person sees in it.
 *
 * @throws Error when the pack's visa track differs from VISA_STAGES (caught by the pack test)
 */
export async function listVisaStages(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { packs: PackLibrary; destinationCountry: Destination },
): Promise<VisaStages> {
  const pack = destinationPack(request.packs, request.destinationCountry);
  const packStages = new Map(
    pack.stages.filter((stage) => stage.track === VISA_TRACK).map((stage) => [stage.code, stage]),
  );
  const groups = await db.visaCase.groupBy({
    by: ['stage'],
    // Spread, not AND: Prisma's groupBy types lose the result shape with a typed AND list.
    // The scope never sets destinationCountry, so nothing is overwritten.
    where: {
      ...visaCaseScope(actor, actorMemberId),
      destinationCountry: request.destinationCountry,
    },
    _count: { _all: true },
  });
  const counts = new Map<VisaStage, number>();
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
    stages: VISA_STAGES.map((code) => {
      const stage = packStages.get(code);
      if (!stage) throw new Error(`Pack ${manifest.code} has no visa stage ${code}`);
      return { code, name: stage.name_en, count: counts.get(code) ?? 0 };
    }),
  };
}

/**
 * A visa case's stage changes, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listVisaHistory(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { visaCaseId: string; page: { cursor?: string | undefined; limit: number } },
): Promise<{ items: VisaStageChange[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const visaCase = await loadVisibleVisaCase(db, actor, actorMemberId, request.visaCaseId);
  const rows = await db.visaStageChange.findMany({
    where: { visaCaseId: visaCase.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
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
