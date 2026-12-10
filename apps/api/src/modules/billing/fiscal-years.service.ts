import {
  formatPlatformDocumentNumber,
  nextFiscalYearLabel,
  PLATFORM_SERIES_KINDS,
  type FiscalYear,
  type PlatformSeriesKind,
  type StartFiscalYearBody,
} from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError } from '../../platform/errors';

/**
 * Our invoice and credit note numbers: one series per kind and Nepali fiscal
 * year, with no gaps. No sourced BS calendar exists, so finance starts each
 * fiscal year by hand (Release 1 plan, area 11).
 */

const FIRST_NUMBER = 1;
const MAX_CURRENT_READ = 2;
const SERIES_LIST_LIMIT = 40;

/** @returns Every series, newest fiscal year first (IDs grow with time) */
export async function listFiscalYears(db: AdminTransaction): Promise<{ items: FiscalYear[] }> {
  const items = await db.platformInvoiceSeries.findMany({
    orderBy: { id: 'desc' },
    take: SERIES_LIST_LIMIT,
    select: { kind: true, fiscalYearLabel: true, nextNumber: true, current: true },
  });
  return { items };
}

/**
 * Starts a fiscal year: an invoice series and a credit note series from 1,
 * current from now. The previous year's series stop being current; their
 * numbers stay as they are. Only the year after the latest one may start, so
 * a typing mistake cannot skip a year or go back one. The first year ever may
 * be any valid label.
 *
 * @throws AppError conflict (`fiscal_year: already_started`) for the latest year again
 * @throws AppError conflict (`fiscal_year: not_next_fiscal_year`) for any year but the next
 */
export async function startFiscalYear(
  db: AdminTransaction,
  body: StartFiscalYearBody,
): Promise<{ fiscalYearLabel: string }> {
  // IDs grow with time, so the newest series row belongs to the latest year started.
  const [latest] = await db.platformInvoiceSeries.findMany({
    orderBy: { id: 'desc' },
    take: 1,
    select: { fiscalYearLabel: true },
  });
  if (latest) assertNextFiscalYear(latest.fiscalYearLabel, body.label);
  await db.platformInvoiceSeries.updateMany({ where: { current: true }, data: { current: false } });
  for (const kind of PLATFORM_SERIES_KINDS) {
    // Two admins starting the same year at once: the unique index on kind and label refuses one.
    await db.platformInvoiceSeries.create({
      data: { kind, fiscalYearLabel: body.label, nextNumber: FIRST_NUMBER, current: true },
      select: { id: true },
    });
  }
  return { fiscalYearLabel: body.label };
}

function assertNextFiscalYear(latestLabel: string, label: string): void {
  if (label === latestLabel) {
    throw new AppError('conflict', 'This fiscal year has already been started', {
      issues: [{ path: 'fiscal_year', message: 'already_started' }],
    });
  }
  const expected = nextFiscalYearLabel(latestLabel);
  if (label !== expected) {
    // Shown to finance as it is: one sentence naming the year to type instead.
    const message = expected
      ? `Only ${expected} can be started: it is the year after ${latestLabel}, the latest one started.`
      : `Only the year after ${latestLabel}, the latest one started, can be started.`;
    throw new AppError('conflict', message, {
      issues: [{ path: 'fiscal_year', message: 'not_next_fiscal_year' }],
    });
  }
}

function noCurrentFiscalYear(): AppError {
  return new AppError(
    'conflict',
    'No fiscal year has been started, so there is no number to give. Start the fiscal year first',
    { issues: [{ path: 'fiscal_year', message: 'no_current_fiscal_year' }] },
  );
}

/**
 * Takes the next number of the current series of a kind, inside the issuing
 * transaction. Two issues at once conflict on the series row and one is
 * refused; a rolled-back issue gives its number back, so there are no gaps.
 *
 * @returns The printed number and its fiscal year
 * @throws AppError conflict (`no_current_fiscal_year`), or when two years are current at once
 */
export async function takeNextPlatformNumber(
  db: AdminTransaction,
  kind: PlatformSeriesKind,
): Promise<{ number: string; fiscalYearLabel: string }> {
  const current = await db.platformInvoiceSeries.findMany({
    where: { kind, current: true },
    take: MAX_CURRENT_READ,
    select: { id: true, fiscalYearLabel: true },
  });
  const [series] = current;
  if (!series) throw noCurrentFiscalYear();
  if (current.length > 1) {
    throw new AppError('conflict', 'More than one fiscal year is current. Ask the platform owner', {
      issues: [{ path: 'fiscal_year', message: 'several_current' }],
    });
  }
  const taken = await db.platformInvoiceSeries.update({
    where: { id: series.id },
    data: { nextNumber: { increment: 1 } },
    select: { nextNumber: true },
  });
  return {
    number: formatPlatformDocumentNumber(kind, series.fiscalYearLabel, taken.nextNumber - 1),
    fiscalYearLabel: series.fiscalYearLabel,
  };
}
