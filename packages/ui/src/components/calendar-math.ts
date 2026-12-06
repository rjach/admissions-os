/**
 * Calendar arithmetic on date-only strings (`YYYY-MM-DD`), always in UTC, so a
 * date never shifts by a day with the device's time zone. Gregorian (AD) only:
 * dates from Nepali documents keep their own calendar elsewhere.
 */

const DAYS_PER_WEEK = 7;
const MS_PER_DAY = 86_400_000;
const WEEKS_SHOWN = 6;

export interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** @returns the date as a UTC Date, or null when the text is not a real date */
export function parseIsoDate(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && toIso(date) === iso ? date : null;
}

/** @returns today's date in UTC as `YYYY-MM-DD` */
export function todayIso(now: Date = new Date()): string {
  return toIso(now);
}

/** @returns the date `days` after `iso` (negative goes back) */
export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  return toIso(new Date(date.getTime() + days * MS_PER_DAY));
}

/** @returns the same day `months` later, clamped to the end of a shorter month */
export function addMonths(iso: string, months: number): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return toIso(target);
}

/** @returns the first day of the month that holds `iso` */
export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/**
 * Six weeks of days for a month view, starting on Monday, with the days of
 * the months either side marked as outside.
 */
export function monthGrid(monthIso: string): CalendarDay[] {
  const first = parseIsoDate(startOfMonth(monthIso));
  if (!first) return [];
  const mondayOffset = (first.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  const start = new Date(first.getTime() - mondayOffset * MS_PER_DAY);
  const month = first.getUTCMonth();
  return Array.from({ length: WEEKS_SHOWN * DAYS_PER_WEEK }, (_, index) => {
    const date = new Date(start.getTime() + index * MS_PER_DAY);
    return { iso: toIso(date), day: date.getUTCDate(), inMonth: date.getUTCMonth() === month };
  });
}

/** @returns whether `iso` is outside the allowed range (both ends included) */
export function isOutOfRange(iso: string, min?: string, max?: string): boolean {
  return (min !== undefined && iso < min) || (max !== undefined && iso > max);
}
