/**
 * Money and dates as a student reads them. Amounts are integer minor units
 * (paisa) with a currency code; timestamps from the API are UTC and shown in
 * the phone's own time zone. No libraries: `Intl` does all of it. The same
 * rules as apps/web/src/lib/money.ts and format.ts.
 */

/** NPR and AUD both have 100 minor units to the major unit. */
const MINOR_DIGITS = 2;
const MINOR_PER_MAJOR = 100;
// NPR is read with lakh and crore grouping in Nepal; AUD with thousands.
const LOCALE_BY_CURRENCY: Record<string, string> = { NPR: 'en-IN', AUD: 'en-AU' };
const DEFAULT_LOCALE = 'en-GB';
const DATE_LOCALE = 'en-GB';
const INTAKE_PATTERN = /^(\d{4})-(\d{2})$/;

const dateFormat = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dateTimeFormat = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const monthFormat = new Intl.DateTimeFormat(DATE_LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * An amount for reading, currency code first: "NPR 12,00,000.00". Display
 * only; the division never feeds a stored value.
 *
 * @param minor - Integer minor units
 * @param currency - ISO 4217 code
 */
export function formatMoney(minor: number, currency: string): string {
  const format = new Intl.NumberFormat(LOCALE_BY_CURRENCY[currency] ?? DEFAULT_LOCALE, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: MINOR_DIGITS,
    maximumFractionDigits: MINOR_DIGITS,
  });
  // Some engines put a no-break space after the code; a plain space reads the same and copies cleanly.
  return format.format(minor / MINOR_PER_MAJOR).replace(/\u00a0/g, ' ');
}

/** @returns "6 Dec 2026" in the phone's time zone, or the input if it is not a date */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

/** @returns "6 Dec 2026, 14:05" in the phone's time zone, or the input if it is not a date */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTimeFormat.format(date);
}

/** @returns "February 2027" for `2027-02`; the input unchanged if it is not a month */
export function formatIntake(intake: string): string {
  const match = INTAKE_PATTERN.exec(intake);
  if (!match) return intake;
  return monthFormat.format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
}
