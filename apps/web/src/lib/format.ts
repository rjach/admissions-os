/**
 * Dates as people read them. Timestamps from the API are UTC; they are shown
 * in the person's own time zone. Intakes are months (`2027-02`) and have no
 * time zone. No date library: `Intl` does all of it.
 */

const LOCALE = 'en-GB';
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const MONTHS_PER_YEAR = 12;
const INTAKE_PATTERN = /^(\d{4})-(\d{2})$/;

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const timeFormat = new Intl.DateTimeFormat(LOCALE, {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const monthFormat = new Intl.DateTimeFormat(LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** @returns "6 Dec 2026" in the person's time zone */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

/** @returns "6 Dec 2026, 14:05" in the person's time zone */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTimeFormat.format(date);
}

/** @returns "9:40 pm" in the person's time zone */
export function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : timeFormat.format(date);
}

/** @returns "February 2027" for `2027-02`; the input unchanged if it is not a month */
export function formatIntake(intake: string): string {
  const match = INTAKE_PATTERN.exec(intake);
  if (!match) return intake;
  return monthFormat.format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
}

/**
 * The months from this one onwards, for picking an intake. Generated, not a
 * list of real intakes: which months a provider takes students is a pack fact.
 *
 * @param count - How many months to offer
 * @param from - Today, passed in so tests can fix it
 */
export function upcomingMonths(count: number, from: Date): { value: string; label: string }[] {
  const startIndex = from.getFullYear() * MONTHS_PER_YEAR + from.getMonth();
  return Array.from({ length: count }, (_, offset) => {
    const index = startIndex + offset;
    const year = Math.floor(index / MONTHS_PER_YEAR);
    const month = String((index % MONTHS_PER_YEAR) + 1).padStart(2, '0');
    const value = `${String(year)}-${month}`;
    return { value, label: formatIntake(value) };
  });
}

/**
 * A day picked in a DatePicker (`YYYY-MM-DD`) as the end of that day in the
 * person's time zone, which is what "due on 6 December" means to them.
 */
export function endOfLocalDay(isoDate: string): string {
  return new Date(`${isoDate}T23:59:00`).toISOString();
}

/** A timestamp as the local calendar day it falls on, `YYYY-MM-DD`, for a DatePicker. */
export function localDayOf(iso: string): string {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear())}-${month}-${day}`;
}

export type DueTone = 'overdue' | 'today' | 'later';

/**
 * How soon something is due, in words, by the person's calendar days.
 *
 * @param dueAt - UTC timestamp
 * @param now - The current time, passed in so tests can fix it
 */
export function describeDue(dueAt: string, now: Date): { label: string; tone: DueTone } {
  const due = new Date(dueAt);
  const days = Math.round(
    (startOfLocalDay(due).getTime() - startOfLocalDay(now).getTime()) / MILLISECONDS_PER_DAY,
  );
  if (due.getTime() < now.getTime() && days < 0) return { label: 'Overdue', tone: 'overdue' };
  if (days <= 0) return { label: 'Today', tone: 'today' };
  if (days === 1) return { label: 'Tomorrow', tone: 'later' };
  return { label: formatDate(dueAt), tone: 'later' };
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
