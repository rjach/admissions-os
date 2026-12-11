import {
  DESTINATION_COUNTRIES,
  providerGates,
  type CreateProviderBody,
  type Provider,
  type ProviderGate,
  type ProviderListItem,
  type ProviderListQuery,
  type RecordRegistrationCheckBody,
  type RegistrationCheck,
  type UpdateProviderBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor } from '../students';

/**
 * Providers and their registration checks (`docs/03-workflows.md`, step 5).
 * Nothing about a provider's registration is written in code: a person
 * records what the official register said, with the page and the date.
 */

const ISO_DATE_LENGTH = 'YYYY-MM-DD'.length;
const NOT_ARCHIVED = { OR: [{ archivedAt: { isSet: false } }, { archivedAt: null }] };
const ARCHIVED = { archivedAt: { not: null } };

/** What a change to a provider needs: the transaction, who acts and the time. */
export interface ProviderWork {
  db: TenantTransaction;
  actor: Actor;
  memberId: string;
  now: Date;
}

/**
 * The calendar day of a moment in UTC, `YYYY-MM-DD`, as gates compare it.
 *
 * @param moment - Usually the clock's now
 */
export function isoDay(moment: Date): string {
  return moment.toISOString().slice(0, ISO_DATE_LENGTH);
}

type Destination = (typeof DESTINATION_COUNTRIES)[number];

function asDestination(value: string): Destination {
  const known = DESTINATION_COUNTRIES.find((country) => country === value);
  // Written only from DestinationSchema; anything else is a corrupted row.
  if (!known) throw new Error(`Provider destination is not a served country`);
  return known;
}

export const PROVIDER_GATE_FIELDS = {
  id: true,
  name: true,
  destinationCountry: true,
  archivedAt: true,
  registrationStatus: true,
  registrationCheckedOn: true,
  agreementStartsOn: true,
  agreementEndsOn: true,
} as const;

export interface ProviderGateRow {
  id: string;
  name: string;
  destinationCountry: string;
  archivedAt: Date | null;
  registrationStatus: 'registered' | 'not_registered' | null;
  registrationCheckedOn: string | null;
  agreementStartsOn: string | null;
  agreementEndsOn: string | null;
}

/**
 * The gates closed today for a provider row.
 *
 * @param today - From isoDay
 */
export function gatesOf(row: ProviderGateRow, today: string): ProviderGate[] {
  return providerGates({
    archived: row.archivedAt !== null,
    registration:
      row.registrationStatus === null || row.registrationCheckedOn === null
        ? null
        : { status: row.registrationStatus, checkedOn: row.registrationCheckedOn },
    agreement: { startsOn: row.agreementStartsOn, endsOn: row.agreementEndsOn },
    today,
  });
}

const PROVIDER_LIST_FIELDS = {
  ...PROVIDER_GATE_FIELDS,
  channel: true,
  aggregatorName: true,
  englishMinimum: true,
  englishMinimumSourceUrl: true,
  englishMinimumCheckedOn: true,
  registrationCheckId: true,
  registrationCode: true,
  updatedAt: true,
} as const;

interface ProviderListRow extends ProviderGateRow {
  channel: ProviderListItem['channel'];
  aggregatorName: string | null;
  englishMinimum: string | null;
  englishMinimumSourceUrl: string | null;
  englishMinimumCheckedOn: string | null;
  registrationCheckId: string | null;
  registrationCode: string | null;
  updatedAt: Date;
}

function toListItem(row: ProviderListRow, today: string): ProviderListItem {
  const { registrationCheckId, registrationStatus, registrationCheckedOn } = row;
  return {
    id: row.id,
    name: row.name,
    destinationCountry: asDestination(row.destinationCountry),
    channel: row.channel,
    aggregatorName: row.aggregatorName,
    englishMinimum: row.englishMinimum,
    englishMinimumSourceUrl: row.englishMinimumSourceUrl,
    englishMinimumCheckedOn: row.englishMinimumCheckedOn,
    registration:
      registrationCheckId && registrationStatus && registrationCheckedOn
        ? {
            checkId: registrationCheckId,
            status: registrationStatus,
            registrationCode: row.registrationCode,
            checkedOn: registrationCheckedOn,
          }
        : null,
    agreementStartsOn: row.agreementStartsOn,
    agreementEndsOn: row.agreementEndsOn,
    archived: row.archivedAt !== null,
    gates: gatesOf(row, today),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * One page of the organisation's providers, newest first.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listProviders(
  db: TenantTransaction,
  query: ProviderListQuery,
  now: Date,
): Promise<{ items: ProviderListItem[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows: ProviderListRow[] = await db.provider.findMany({
    where: {
      AND: [
        query.status === 'archived' ? ARCHIVED : NOT_ARCHIVED,
        query.destinationCountry === undefined
          ? {}
          : { destinationCountry: query.destinationCountry },
        query.cursor ? { id: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: PROVIDER_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  const today = isoDay(now);
  return {
    items: pageRows.map((row) => toListItem(row, today)),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

const CHECK_FIELDS = {
  id: true,
  status: true,
  registrationCode: true,
  sourceUrl: true,
  checkedOn: true,
  note: true,
  recordedByMemberId: true,
  createdAt: true,
} as const;

interface CheckRow {
  id: string;
  status: RegistrationCheck['status'];
  registrationCode: string | null;
  sourceUrl: string;
  checkedOn: string;
  note: string | null;
  recordedByMemberId: string;
  createdAt: Date;
}

function toCheck(row: CheckRow, names: MemberNames): RegistrationCheck {
  return {
    id: row.id,
    status: row.status,
    registrationCode: row.registrationCode,
    sourceUrl: row.sourceUrl,
    checkedOn: row.checkedOn,
    note: row.note,
    recordedBy: memberRef(names, row.recordedByMemberId),
    recordedAt: row.createdAt.toISOString(),
  };
}

/**
 * One provider with its current registration check.
 *
 * @throws AppError not_found for a provider not in this organisation
 */
export async function readProvider(
  db: TenantTransaction,
  providerId: string,
  now: Date,
): Promise<Provider> {
  const row = await db.provider.findUnique({
    where: { id: providerId },
    select: { ...PROVIDER_LIST_FIELDS, portalUrl: true, allocationNote: true, createdAt: true },
  });
  if (!row) throw notFound('Provider', { providerId });
  const check =
    row.registrationCheckId === null
      ? null
      : await db.providerRegistrationCheck.findFirst({
          where: { id: row.registrationCheckId, providerId: row.id },
          select: CHECK_FIELDS,
        });
  const names = await loadMemberNames(db, [check?.recordedByMemberId]);
  return {
    ...toListItem(row, isoDay(now)),
    portalUrl: row.portalUrl,
    allocationNote: row.allocationNote,
    currentCheck: check ? toCheck(check, names) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * A provider's registration checks, newest first.
 *
 * @throws AppError not_found for a provider not in this organisation; invalid_input for a bad cursor
 */
export async function listRegistrationChecks(
  db: TenantTransaction,
  request: { providerId: string; page: { cursor?: string | undefined; limit: number } },
): Promise<{ items: RegistrationCheck[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const provider = await loadProvider(db, request.providerId);
  const rows: CheckRow[] = await db.providerRegistrationCheck.findMany({
    where: { providerId: provider.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: CHECK_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.recordedByMemberId),
  );
  return {
    items: pageRows.map((row) => toCheck(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

async function loadProvider(db: TenantTransaction, providerId: string): Promise<{ id: string }> {
  const provider = await db.provider.findUnique({
    where: { id: providerId },
    select: { id: true },
  });
  if (!provider) throw notFound('Provider', { providerId });
  return provider;
}

function invalid(path: string, message: string): AppError {
  return new AppError('invalid_input', 'The request is not valid', {
    issues: [{ path, message }],
  });
}

function assertEnglishMinimum(
  minimum: string | null | undefined,
  sourceUrl: string | null | undefined,
  checkedOn: string | null | undefined,
  today: string,
): void {
  const count = [minimum, sourceUrl, checkedOn].filter(Boolean).length;
  if (count !== 0 && count !== 3) {
    throw invalid(
      'body.englishMinimum',
      'Record the requirement, source URL and checked date together',
    );
  }
  if (checkedOn && checkedOn > today) {
    throw invalid('body.englishMinimumCheckedOn', 'The checked date cannot be in the future');
  }
}

/**
 * Creates a provider. It opens the gate only once a registration check is recorded.
 *
 * @returns The new provider's ID
 */
export async function createProvider(
  work: ProviderWork,
  body: CreateProviderBody,
): Promise<{ providerId: string }> {
  assertEnglishMinimum(
    body.englishMinimum,
    body.englishMinimumSourceUrl,
    body.englishMinimumCheckedOn,
    isoDay(work.now),
  );
  const created = await work.db.provider.create({
    data: {
      orgId: work.actor.orgId,
      name: body.name,
      destinationCountry: body.destinationCountry,
      channel: body.channel,
      aggregatorName: body.channel === 'aggregator' ? (body.aggregatorName ?? null) : null,
      portalUrl: body.portalUrl ?? null,
      allocationNote: body.allocationNote ?? null,
      englishMinimum: body.englishMinimum ?? null,
      englishMinimumSourceUrl: body.englishMinimumSourceUrl ?? null,
      englishMinimumCheckedOn: body.englishMinimumCheckedOn ?? null,
      agreementStartsOn: body.agreementStartsOn ?? null,
      agreementEndsOn: body.agreementEndsOn ?? null,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { providerId: created.id };
}

function assertConsistentProvider(merged: {
  channel: ProviderListItem['channel'];
  aggregatorName: string | null;
  agreementStartsOn: string | null;
  agreementEndsOn: string | null;
}): void {
  if (merged.channel === 'aggregator' && merged.aggregatorName === null) {
    throw invalid('body.aggregatorName', 'Name the aggregator');
  }
  if (merged.agreementEndsOn !== null && merged.agreementStartsOn === null) {
    throw invalid('body.agreementStartsOn', 'Record when the agreement starts');
  }
  if (
    merged.agreementStartsOn !== null &&
    merged.agreementEndsOn !== null &&
    merged.agreementEndsOn < merged.agreementStartsOn
  ) {
    throw invalid('body.agreementEndsOn', 'The agreement must end on or after its start');
  }
}

/**
 * Changes a provider, or archives or restores it. Archiving stops new
 * applications; existing ones are untouched.
 *
 * @throws AppError not_found for a provider not in this organisation; invalid_input when the
 *   result would be inconsistent (an aggregator without a name, an agreement ending before it starts)
 */
export async function updateProvider(
  work: ProviderWork,
  request: { providerId: string; body: UpdateProviderBody },
): Promise<{ providerId: string }> {
  const { db } = work;
  const { body } = request;
  const current = await db.provider.findUnique({
    where: { id: request.providerId },
    select: {
      id: true,
      channel: true,
      aggregatorName: true,
      agreementStartsOn: true,
      agreementEndsOn: true,
      englishMinimum: true,
      englishMinimumSourceUrl: true,
      englishMinimumCheckedOn: true,
    },
  });
  if (!current) throw notFound('Provider', { providerId: request.providerId });
  const channel = body.channel ?? current.channel;
  const merged = {
    channel,
    aggregatorName:
      channel === 'direct'
        ? null
        : body.aggregatorName === undefined
          ? current.aggregatorName
          : body.aggregatorName,
    agreementStartsOn:
      body.agreementStartsOn === undefined ? current.agreementStartsOn : body.agreementStartsOn,
    agreementEndsOn:
      body.agreementEndsOn === undefined ? current.agreementEndsOn : body.agreementEndsOn,
  };
  assertConsistentProvider(merged);
  const englishMinimum =
    body.englishMinimum === undefined ? current.englishMinimum : body.englishMinimum;
  const englishMinimumSourceUrl =
    body.englishMinimumSourceUrl === undefined
      ? current.englishMinimumSourceUrl
      : body.englishMinimumSourceUrl;
  const englishMinimumCheckedOn =
    body.englishMinimumCheckedOn === undefined
      ? current.englishMinimumCheckedOn
      : body.englishMinimumCheckedOn;
  assertEnglishMinimum(
    englishMinimum,
    englishMinimumSourceUrl,
    englishMinimumCheckedOn,
    isoDay(work.now),
  );
  await db.provider.update({
    where: { id: current.id },
    data: {
      name: body.name,
      ...merged,
      portalUrl: body.portalUrl,
      allocationNote: body.allocationNote,
      englishMinimum,
      englishMinimumSourceUrl,
      englishMinimumCheckedOn,
      ...(body.archived === undefined ? {} : { archivedAt: body.archived ? work.now : null }),
    },
    select: { id: true },
  });
  return { providerId: current.id };
}

/**
 * Records what a person read on the official register. The check becomes the
 * provider's current one unless a check with a later `checkedOn` is already
 * recorded; then it is kept as history only. The write is conditional, so two
 * checks recorded at once cannot leave an older one current.
 *
 * @throws AppError not_found for a provider not in this organisation; invalid_input for a
 *   check dated in the future
 */
export async function recordRegistrationCheck(
  work: ProviderWork,
  request: { providerId: string; body: RecordRegistrationCheckBody },
): Promise<{ providerId: string; checkId: string; isCurrent: boolean }> {
  const { db, actor } = work;
  const { body } = request;
  if (body.checkedOn > isoDay(work.now)) {
    throw invalid('body.checkedOn', 'A check cannot be dated in the future');
  }
  const provider = await loadProvider(db, request.providerId);
  const registrationCode = body.registrationCode ?? null;
  const check = await db.providerRegistrationCheck.create({
    data: {
      orgId: actor.orgId,
      providerId: provider.id,
      status: body.status,
      registrationCode,
      sourceUrl: body.sourceUrl,
      checkedOn: body.checkedOn,
      note: body.note ?? null,
      recordedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  const updated = await db.provider.updateMany({
    where: {
      id: provider.id,
      OR: [
        { registrationCheckedOn: { isSet: false } },
        { registrationCheckedOn: null },
        { registrationCheckedOn: { lte: body.checkedOn } },
      ],
    },
    data: {
      registrationCheckId: check.id,
      registrationStatus: body.status,
      registrationCode,
      registrationCheckedOn: body.checkedOn,
    },
  });
  return { providerId: provider.id, checkId: check.id, isCurrent: updated.count === 1 };
}

/**
 * Loads a provider and refuses it while any gate is closed: archived, no
 * registration check, not registered, a check out of date, or no agreement in
 * force. Each closed gate is named as an issue the web app words.
 *
 * @returns The provider's ID, name and destination
 * @throws AppError not_found for a provider not in this organisation; conflict listing closed gates
 */
export async function loadOpenProvider(
  db: TenantTransaction,
  providerId: string,
  now: Date,
): Promise<{ id: string; name: string; destinationCountry: Destination }> {
  const row = await db.provider.findUnique({
    where: { id: providerId },
    select: PROVIDER_GATE_FIELDS,
  });
  if (!row) throw notFound('Provider', { providerId });
  const closed = gatesOf(row, isoDay(now));
  if (closed.length > 0) {
    throw new AppError('conflict', 'This provider cannot take applications yet', {
      issues: closed.map((gate) => ({ path: 'provider_gate', message: gate })),
      logContext: { providerId: row.id, gates: closed.join(',') },
    });
  }
  return { id: row.id, name: row.name, destinationCountry: asDestination(row.destinationCountry) };
}
