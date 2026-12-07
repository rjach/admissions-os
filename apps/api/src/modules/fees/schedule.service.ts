import {
  BASIS_POINTS_WHOLE,
  FEE_CURRENCY,
  formatNpr,
  type CreateFeeScheduleItemBody,
  type FeeScheduleItem,
  type FeeSchedulePublication,
  type FeeScheduleQuery,
  type UpdateFeeScheduleItemBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { isoDay } from '../providers';
import { assertIdCursor } from '../students';
import type { FeeWork } from './fee-work';

/**
 * The consultancy's fee schedule (Release 1 plan, area 6: "Same fee for the
 * same service"). Invoice lines come from it. Items are archived, never
 * deleted; an invoice keeps its own copy of the name and amount it used.
 */

const NOT_ARCHIVED = { OR: [{ archivedAt: { isSet: false } }, { archivedAt: null }] };
const ARCHIVED = { archivedAt: { not: null } };

export const SCHEDULE_ITEM_FIELDS = {
  id: true,
  name: true,
  description: true,
  amountMinor: true,
  vatApplies: true,
  refusalRefundBps: true,
  archivedAt: true,
  updatedAt: true,
} as const;

interface ScheduleItemRow {
  id: string;
  name: string;
  description: string | null;
  amountMinor: number;
  vatApplies: boolean;
  refusalRefundBps: number;
  archivedAt: Date | null;
  updatedAt: Date;
}

function toScheduleItem(row: ScheduleItemRow): FeeScheduleItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    amountMinor: row.amountMinor,
    currency: FEE_CURRENCY,
    vatApplies: row.vatApplies,
    refusalRefundBps: row.refusalRefundBps,
    status: row.archivedAt === null ? 'active' : 'archived',
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * One page of the schedule, oldest first: the active items or the archived ones.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listSchedule(
  db: TenantTransaction,
  query: FeeScheduleQuery,
): Promise<{ items: FeeScheduleItem[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows = await db.feeScheduleItem.findMany({
    where: {
      AND: [
        query.status === 'active' ? NOT_ARCHIVED : ARCHIVED,
        ...(query.cursor ? [{ id: { gt: query.cursor } }] : []),
      ],
    },
    orderBy: { id: 'asc' },
    take: query.limit + 1,
    select: SCHEDULE_ITEM_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  return {
    items: pageRows.map(toScheduleItem),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/** Adds an item to the schedule. */
export async function createScheduleItem(
  work: FeeWork,
  body: CreateFeeScheduleItemBody,
): Promise<{ scheduleItemId: string }> {
  const created = await work.db.feeScheduleItem.create({
    data: {
      orgId: work.actor.orgId,
      name: body.name,
      description: body.description ?? null,
      amountMinor: body.amountMinor,
      currency: FEE_CURRENCY,
      vatApplies: body.vatApplies,
      refusalRefundBps: body.refusalRefundBps,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { scheduleItemId: created.id };
}

async function loadActiveItem(db: TenantTransaction, scheduleItemId: string) {
  const item = await db.feeScheduleItem.findUnique({
    where: { id: scheduleItemId },
    select: { id: true, archivedAt: true },
  });
  if (!item) throw notFound('Fee schedule item', { scheduleItemId });
  if (item.archivedAt !== null) throw scheduleItemArchived(item.id);
  return item;
}

/** The refusal for using or changing an archived schedule item. */
export function scheduleItemArchived(scheduleItemId: string): AppError {
  return new AppError('conflict', 'This fee is archived', {
    issues: [{ path: 'schedule_item', message: 'schedule_item_archived' }],
    logContext: { scheduleItemId },
  });
}

/**
 * Changes an active item. Invoices already issued keep the name and amount
 * they copied.
 *
 * @throws AppError not_found; conflict for an archived item
 */
export async function updateScheduleItem(
  work: FeeWork,
  request: { scheduleItemId: string; body: UpdateFeeScheduleItemBody },
): Promise<{ scheduleItemId: string }> {
  const item = await loadActiveItem(work.db, request.scheduleItemId);
  const { body } = request;
  await work.db.feeScheduleItem.update({
    where: { id: item.id },
    data: {
      name: body.name,
      description: body.description,
      amountMinor: body.amountMinor,
      vatApplies: body.vatApplies,
      refusalRefundBps: body.refusalRefundBps,
    },
    select: { id: true },
  });
  return { scheduleItemId: item.id };
}

/**
 * Archives an item: it can no longer be put on an invoice. There is no
 * delete; invoices that used it keep their copy.
 *
 * @throws AppError not_found; conflict when already archived
 */
export async function archiveScheduleItem(
  work: FeeWork,
  scheduleItemId: string,
): Promise<{ scheduleItemId: string }> {
  const item = await loadActiveItem(work.db, scheduleItemId);
  await work.db.feeScheduleItem.update({
    where: { id: item.id },
    data: { archivedAt: work.now },
    select: { id: true },
  });
  return { scheduleItemId: item.id };
}

/** More active fees than any consultancy publishes; the copy says when it stopped. */
export const MAX_PUBLISHED_ITEMS = 200;
const PERCENT_BASIS_POINTS = BASIS_POINTS_WHOLE / 100;

function percentOf(basisPoints: number): string {
  return `${String(basisPoints / PERCENT_BASIS_POINTS)} %`;
}

function publishedItem(item: ScheduleItemRow, chargesVat: boolean): string {
  const vat = chargesVat && item.vatApplies ? ' plus VAT' : '';
  const lines = [`${item.name}: ${formatNpr(item.amountMinor)}${vat}`];
  if (item.description !== null) lines.push(item.description);
  if (item.refusalRefundBps > 0) {
    lines.push(
      `If the student visa is refused: ${percentOf(item.refusalRefundBps)} of what was paid for this fee is refunded.`,
    );
  }
  return lines.join('\n');
}

/**
 * The active schedule as plain text, for the consultancy to paste on its own
 * website (Release 1 plan, area 6: "Fee publication"). Nothing is published
 * by us. Amounts come from the schedule; "plus VAT" appears only when the
 * organisation has a VAT number.
 *
 * @throws AppError not_found when the organisation record is missing
 */
export async function publishSchedule(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: Actor,
  now: Date,
): Promise<FeeSchedulePublication> {
  const organisation = await directory.organisation.findUnique({
    where: { id: actor.orgId },
    select: { name: true },
  });
  if (!organisation) throw notFound('Organisation', { orgId: actor.orgId });
  const profile = await db.organisationProfile.findFirst({
    select: { legalName: true, vatNumber: true },
  });
  const rows = await db.feeScheduleItem.findMany({
    where: NOT_ARCHIVED,
    orderBy: { id: 'asc' },
    take: MAX_PUBLISHED_ITEMS + 1,
    select: SCHEDULE_ITEM_FIELDS,
  });
  const items = rows.slice(0, MAX_PUBLISHED_ITEMS);
  const chargesVat = Boolean(profile?.vatNumber);
  const generatedOn = isoDay(now);
  const header = [
    `Fees of ${profile?.legalName ?? organisation.name}`,
    `As of ${generatedOn}. Amounts in Nepali rupees. Fees are paid by bank or digital payment only; a receipt is issued for every payment.`,
  ].join('\n');
  const footer =
    rows.length > MAX_PUBLISHED_ITEMS
      ? [`Only the first ${String(MAX_PUBLISHED_ITEMS)} fees are listed.`]
      : [];
  const text = [header, ...items.map((item) => publishedItem(item, chargesVat)), ...footer].join(
    '\n\n',
  );
  return { text, itemCount: items.length, generatedOn };
}
