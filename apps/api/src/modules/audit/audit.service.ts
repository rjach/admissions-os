import {
  MAX_EXPORT_ROWS,
  ObjectIdSchema,
  type AuditEvent,
  type AuditFilter,
  type MemberRef,
  type PageQuery,
} from '@aos/shared';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { toCsv } from '../compliance';
import { loadMembersByUserId } from '../members';

/**
 * The organisation's own audit log, as its owner reads it (`/compliance/audit`).
 * Events written from the admin portal show as Admissions OS support, with no
 * person named; events written by a background job show as the system, with
 * the person whose action queued it.
 */

const MS_PER_DAY = 86_400_000;

const EVENT_FIELDS = {
  id: true,
  action: true,
  resourceType: true,
  resourceId: true,
  actorUserId: true,
  actorKind: true,
  onBehalfOfUserId: true,
  occurredAt: true,
} as const;

interface EventRow {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  actorUserId: string;
  actorKind: 'member' | 'platform_support' | 'system' | 'student' | null;
  onBehalfOfUserId: string | null;
  occurredAt: Date;
}

function assertEventCursor(cursor: string | undefined): void {
  if (cursor !== undefined && !ObjectIdSchema.safeParse(cursor).success) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
}

/**
 * The query for a filter. A colleague is matched by their user ID, read
 * through the tenant client: a member of another organisation matches nothing.
 *
 * @returns The filter, or null when it can match no event
 */
/**
 * A member's event. The audit writer leaves `actorKind` unset for members
 * (only support, student and system events carry one), and on MongoDB an
 * equality match on `'member'` misses an unset field.
 */
const MEMBER_EVENT = [
  { actorKind: { isSet: false } },
  { actorKind: null },
  { actorKind: 'member' as const },
];

async function whereFor(db: TenantTransaction, filter: AuditFilter) {
  let actorUserId: string | undefined;
  if (filter.memberId !== undefined) {
    const member = await db.membership.findUnique({
      where: { id: filter.memberId },
      select: { userId: true },
    });
    if (!member) return null;
    actorUserId = member.userId;
  }
  const occurredAt = {
    ...(filter.from ? { gte: new Date(`${filter.from}T00:00:00.000Z`) } : {}),
    ...(filter.to ? { lt: new Date(Date.parse(`${filter.to}T00:00:00.000Z`) + MS_PER_DAY) } : {}),
  };
  return {
    ...(actorUserId ? { actorUserId, OR: MEMBER_EVENT } : {}),
    ...(filter.action ? { action: filter.action } : {}),
    ...(filter.resourceType ? { resourceType: filter.resourceType } : {}),
    ...(filter.from || filter.to ? { occurredAt } : {}),
  };
}

async function toEvents(db: TenantTransaction, rows: readonly EventRow[]): Promise<AuditEvent[]> {
  const members = await loadMembersByUserId(
    db,
    rows.flatMap((row) => [
      row.actorUserId,
      ...(row.onBehalfOfUserId ? [row.onBehalfOfUserId] : []),
    ]),
  );
  const named = (userId: string | null): MemberRef | null =>
    userId === null ? null : (members.get(userId) ?? null);
  return rows.map((row) => {
    // Unset on events written before the field existed: those are all members.
    const actorKind = row.actorKind ?? 'member';
    const actorUserId = actorKind === 'member' ? row.actorUserId : null;
    const onBehalfOfUserId = actorKind === 'system' ? row.onBehalfOfUserId : null;
    return {
      id: row.id,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      actorKind,
      actorUserId,
      onBehalfOfUserId,
      occurredAt: row.occurredAt.toISOString(),
      actor: named(actorUserId),
      onBehalfOf: named(onBehalfOfUserId),
    };
  });
}

/**
 * One page of the audit log, newest first, filtered.
 *
 * @throws AppError invalid_input for a cursor that is not an event ID
 */
export async function listAuditEvents(db: TenantTransaction, query: PageQuery & AuditFilter) {
  assertEventCursor(query.cursor);
  const where = await whereFor(db, query);
  if (where === null) return { items: [], nextCursor: null };
  const rows: EventRow[] = await db.auditEvent.findMany({
    where: { ...where, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: EVENT_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  return {
    items: await toEvents(db, pageRows),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

const ACTOR_LABEL = {
  platform_support: 'Admissions OS support',
  system: 'Admissions OS (automatic)',
  student: 'Student portal',
} as const;

/**
 * The filtered audit log as CSV, newest first, at most MAX_EXPORT_ROWS rows.
 * A larger set says so: narrow the filter.
 */
export async function exportAuditEvents(db: TenantTransaction, filter: AuditFilter) {
  const where = await whereFor(db, filter);
  const rows: EventRow[] =
    where === null
      ? []
      : await db.auditEvent.findMany({
          where,
          orderBy: { id: 'desc' },
          take: MAX_EXPORT_ROWS + 1,
          select: EVENT_FIELDS,
        });
  const kept = rows.slice(0, MAX_EXPORT_ROWS);
  const events = await toEvents(db, kept);
  const csv = toCsv([
    ['Occurred at (UTC)', 'Action', 'Record type', 'Record ID', 'By', 'On behalf of'],
    ...events.map((event) => [
      event.occurredAt,
      event.action,
      event.resourceType,
      event.resourceId,
      event.actorKind === 'member' ? (event.actor?.name ?? null) : ACTOR_LABEL[event.actorKind],
      event.onBehalfOf?.name ?? null,
    ]),
  ]);
  return {
    fileName: `audit-log-${filter.from ?? 'start'}-${filter.to ?? 'now'}.csv`,
    csv,
    rowCount: kept.length,
    truncated: rows.length > MAX_EXPORT_ROWS,
  };
}
