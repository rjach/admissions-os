import {
  canMoveDataRequest,
  DATA_REQUEST_STATUSES,
  type DataRequest,
  type DataRequestDecision,
  type DataRequestListQuery,
  type DataRequestStatus,
  type PageQuery,
  type PortalDataRequest,
} from '@aos/shared';
import type { Actor, StudentActor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { findForbiddenWording } from '../ai';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor, loadVisibleStudent } from '../students';
import { countWhatsAppHoldings } from './whatsapp-records';

/**
 * Correction and deletion requests (`data_request`). The student makes them
 * in the portal; the owner decides them once, with a note the student reads.
 * Deciding records the decision only. A correction is made on the record
 * itself by a person; a deletion is not carried out by the product until the
 * retention service exists.
 */

/** Open requests one student may hold at once, so the owner's list cannot be flooded. */
export const MAX_OPEN_DATA_REQUESTS = 5;
/** Requests shown on the student's privacy page and in their export. */
export const MAX_OWN_DATA_REQUESTS = 50;

const REQUEST_FIELDS = {
  id: true,
  studentId: true,
  kind: true,
  details: true,
  status: true,
  decisionNote: true,
  decidedByMemberId: true,
  decidedAt: true,
  createdAt: true,
} as const;

interface RequestRow {
  id: string;
  studentId: string;
  kind: PortalDataRequest['kind'];
  details: string;
  status: DataRequestStatus;
  decisionNote: string | null;
  decidedByMemberId: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}

function toPortalRequest(row: RequestRow): PortalDataRequest {
  return {
    id: row.id,
    kind: row.kind,
    details: row.details,
    status: row.status,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

function toStaffRequest(row: RequestRow, names: MemberNames): DataRequest {
  return {
    ...toPortalRequest(row),
    studentId: row.studentId,
    decidedBy: memberRef(names, row.decidedByMemberId),
  };
}

/**
 * Records a request from the student.
 *
 * @param student - From the portal session
 * @throws AppError conflict when the student already has MAX_OPEN_DATA_REQUESTS open
 */
export async function createOwnDataRequest(
  db: TenantTransaction,
  student: StudentActor,
  body: { kind: PortalDataRequest['kind']; details: string },
): Promise<{ studentId: string; dataRequestId: string }> {
  const open = await db.dataRequest.count({
    where: { studentId: student.studentId, status: 'open' },
  });
  if (open >= MAX_OPEN_DATA_REQUESTS) {
    throw new AppError('conflict', 'You have several requests waiting. Wait for a decision first', {
      logContext: { studentId: student.studentId },
    });
  }
  const created = await db.dataRequest.create({
    data: {
      orgId: student.orgId,
      studentId: student.studentId,
      kind: body.kind,
      details: body.details,
      status: 'open',
      portalAccountId: student.portalAccountId,
    },
    select: { id: true },
  });
  return { studentId: student.studentId, dataRequestId: created.id };
}

/** Which of the student's requests to list. */
export type OwnRequestFilter = 'open' | 'decided' | 'all';

const DECIDED_STATUSES = DATA_REQUEST_STATUSES.filter((status) => status !== 'open');

function statusWhere(filter: OwnRequestFilter) {
  if (filter === 'open') return { status: 'open' as const };
  if (filter === 'decided') return { status: { in: [...DECIDED_STATUSES] } };
  return {};
}

/**
 * The student's own requests, newest first.
 *
 * @param filter - Open only, decided only, or all
 */
export async function listOwnDataRequests(
  db: TenantTransaction,
  studentId: string,
  filter: OwnRequestFilter,
): Promise<{ items: PortalDataRequest[]; truncated: boolean }> {
  const rows: RequestRow[] = await db.dataRequest.findMany({
    where: { studentId, ...statusWhere(filter) },
    orderBy: { id: 'desc' },
    take: MAX_OWN_DATA_REQUESTS + 1,
    select: REQUEST_FIELDS,
  });
  return {
    items: rows.slice(0, MAX_OWN_DATA_REQUESTS).map(toPortalRequest),
    truncated: rows.length > MAX_OWN_DATA_REQUESTS,
  };
}

async function pageOfRequests(
  db: TenantTransaction,
  where: { studentId?: string; status?: DataRequestStatus },
  page: PageQuery,
): Promise<{ items: DataRequest[]; nextCursor: string | null }> {
  assertIdCursor(page.cursor);
  const rows: RequestRow[] = await db.dataRequest.findMany({
    where: { ...where, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: REQUEST_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.decidedByMemberId),
  );
  return {
    items: pageRows.map((row) => toStaffRequest(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * The organisation's requests for the owner, newest first, with the status filter.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listDataRequests(
  db: TenantTransaction,
  query: DataRequestListQuery,
): Promise<{ items: DataRequest[]; nextCursor: string | null }> {
  return pageOfRequests(db, query.status ? { status: query.status } : {}, query);
}

/**
 * One student's requests on the student record.
 *
 * @throws AppError not_found outside the person's scope or organisation
 */
export async function listStudentDataRequests(
  db: TenantTransaction,
  staff: { actor: Actor; memberId: string },
  request: { studentId: string; page: PageQuery },
): Promise<{ items: DataRequest[]; nextCursor: string | null }> {
  const student = await loadVisibleStudent(db, staff.actor, staff.memberId, request.studentId);
  return pageOfRequests(db, { studentId: student.id }, request.page);
}

/**
 * Refuses a note to the student with wording we never ship: a promised
 * outcome, a prediction or a verdict on a document or person.
 *
 * @throws AppError invalid_input on `body.note`, never echoing the text
 */
function assertPermittedNote(note: string): void {
  const hit = findForbiddenWording(note);
  if (!hit) return;
  throw new AppError('invalid_input', 'The request is not valid', {
    issues: [
      {
        path: 'body.note',
        message:
          'Contains wording we never send: a promised outcome, an outcome prediction, or a judgement on whether a document or person is genuine',
      },
    ],
    logContext: { wordingCategory: hit.category },
  });
}

/**
 * Records the owner's decision on an open request, with the note the student
 * reads. Nothing is corrected or deleted by this. For a deletion request the
 * result lists the student's WhatsApp records, so the owner knows they exist.
 *
 * @throws AppError not_found for a request not in the organisation; conflict when already
 *   decided or decided meanwhile; invalid_input when the note fails the wording filter
 */
export async function decideDataRequest(
  db: TenantTransaction,
  memberId: string,
  request: { dataRequestId: string; status: 'done' | 'declined'; note: string },
  now: Date,
): Promise<DataRequestDecision> {
  const row = await db.dataRequest.findUnique({
    where: { id: request.dataRequestId },
    select: { id: true, studentId: true, status: true, kind: true },
  });
  if (!row) throw notFound('Data request', { dataRequestId: request.dataRequestId });
  assertPermittedNote(request.note);
  const alreadyDecided = new AppError('conflict', 'This request has already been decided', {
    logContext: { dataRequestId: row.id },
  });
  if (!canMoveDataRequest(row.status, request.status)) throw alreadyDecided;
  const moved = await db.dataRequest.updateMany({
    where: { id: row.id, status: row.status },
    data: {
      status: request.status,
      decisionNote: request.note,
      decidedByMemberId: memberId,
      decidedAt: now,
    },
  });
  if (moved.count !== 1) throw alreadyDecided;
  return {
    studentId: row.studentId,
    dataRequestId: row.id,
    whatsApp: row.kind === 'deletion' ? await countWhatsAppHoldings(db, row.studentId) : null,
  };
}
