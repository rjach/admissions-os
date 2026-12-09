const MINOR_UNITS_PER_MAJOR = 100;
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

/**
 * A price from integer minor units, in the plan's own currency. NPR uses the
 * Indian grouping (lakh) that owners in Nepal read.
 *
 * @param minorUnits - Paisa or cents
 * @param currency - ISO 4217 code
 */
export function formatMoney(minorUnits: number, currency: string): string {
  const locale = currency === 'NPR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    minorUnits / MINOR_UNITS_PER_MAJOR,
  );
}

const AMOUNT_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;
const MINOR_DIGITS = 2;

/**
 * Reads an amount typed in rupees, such as `12,000.50`, as integer paisa.
 * Never goes through a float, so `0.29` is 29 paisa, not 28.
 *
 * @param text - What the person typed. Commas and spaces are allowed.
 * @returns Paisa, or null when the text is not an amount with at most two decimals
 */
export function parseAmountToMinor(text: string): number | null {
  const match = AMOUNT_PATTERN.exec(text.replace(/[,\s]/g, ''));
  if (!match) return null;
  const rupees = Number(match[1]);
  const paisa = Number((match[2] ?? '').padEnd(MINOR_DIGITS, '0'));
  const minor = rupees * MINOR_UNITS_PER_MAJOR + paisa;
  return Number.isSafeInteger(minor) ? minor : null;
}

/** @returns paisa as an amount a person can edit, such as `1500.50` */
export function minorToAmountText(minorUnits: number): string {
  const rupees = Math.trunc(minorUnits / MINOR_UNITS_PER_MAJOR);
  const paisa = minorUnits % MINOR_UNITS_PER_MAJOR;
  return paisa === 0
    ? String(rupees)
    : `${String(rupees)}.${String(paisa).padStart(MINOR_DIGITS, '0')}`;
}

const BASIS_POINTS_PER_PERCENT = 100;

/** @returns a rate in basis points as a percentage, such as `13%` or `12.5%` */
export function formatBasisPoints(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / BASIS_POINTS_PER_PERCENT);
  const fraction = String(basisPoints % BASIS_POINTS_PER_PERCENT)
    .padStart(MINOR_DIGITS, '0')
    .replace(/0+$/, '');
  return fraction ? `${String(whole)}.${fraction}%` : `${String(whole)}%`;
}

/** @param iso - An ISO timestamp from the API. Shown as a UTC calendar date. */
export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** @param iso - An ISO timestamp from the API. Shown in UTC, labelled as such by the caller. */
export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}

/** Words for codes the API returns, so a screen never shows `next_billing_date`. */
export const LABELS: Record<string, string> = {
  trial: 'Trial',
  pilot: 'Pilot',
  active: 'Active',
  suspended: 'Suspended',
  invited: 'Invited',
  deactivated: 'Deactivated',
  npr: 'NPR invoice',
  dodo: 'Dodo Payments',
  initial: 'First plan',
  plan: 'Plan change',
  custom_price: 'Custom price',
  pilot_extension: 'Pilot extended',
  now: 'Now',
  next_billing_date: 'Next billing date',
  platform_owner: 'Platform owner',
  support: 'Support',
  finance: 'Finance',
  pack_editor: 'Pack editor',
  global: 'Everyone',
  tenant: 'One tenant',
};

export const label = (code: string): string => LABELS[code] ?? code;

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});
const MS_PER_DAY = 86_400_000;

/**
 * The UTC day of a timestamp, as a heading: "Today", "Yesterday", or the date.
 *
 * @param iso - An ISO timestamp from the API
 * @param now - The current time, for tests
 */
export function formatDay(iso: string, now: Date = new Date()): string {
  const day = iso.slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - MS_PER_DAY).toISOString().slice(0, 10);
  if (day === today) return 'Today';
  if (day === yesterday) return 'Yesterday';
  return dayFormat.format(new Date(iso));
}

/** @param iso - An ISO timestamp from the API. Shown as UTC hours and minutes, labelled. */
export function formatTime(iso: string): string {
  return `${timeFormat.format(new Date(iso))} UTC`;
}
