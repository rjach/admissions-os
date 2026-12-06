const MINOR_UNITS_PER_MAJOR = 100;
const RUPEES_PER_LAKH = 100_000;
const RUPEES_PER_CRORE = 10_000_000;

const groupingByCurrency: Record<string, string> = { NPR: 'en-IN', AUD: 'en-AU', USD: 'en-US' };

/**
 * Formats an amount in minor units with its currency code in front, as on an invoice.
 * NPR uses Indian grouping (12,34,567), which is how amounts are read in Nepal.
 *
 * @param amountMinor - integer minor units (paisa, cents)
 * @param currency - ISO 4217 code
 * @returns for example "AUD 1,234" or "NPR 12,34,567"
 */
export function formatMoney(amountMinor: number, currency: string): string {
  const major = amountMinor / MINOR_UNITS_PER_MAJOR;
  const grouping = groupingByCurrency[currency] ?? 'en-US';
  const number = new Intl.NumberFormat(grouping, {
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
  return `${currency} ${number}`;
}

/**
 * Says a rupee amount the way owners say it: "Rs 12 lakh", "Rs 1.5 crore".
 *
 * @param amountMinor - integer paisa
 * @returns the spoken form, or the grouped number below one lakh
 */
export function formatNprSpoken(amountMinor: number): string {
  const rupees = amountMinor / MINOR_UNITS_PER_MAJOR;
  const spoken = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  if (rupees >= RUPEES_PER_CRORE) return `Rs ${spoken.format(rupees / RUPEES_PER_CRORE)} crore`;
  if (rupees >= RUPEES_PER_LAKH) return `Rs ${spoken.format(rupees / RUPEES_PER_LAKH)} lakh`;
  return `Rs ${spoken.format(rupees)}`;
}

const longDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * @param isoDate - YYYY-MM-DD
 * @returns for example "5 December 2026"
 */
export function formatDate(isoDate: string): string {
  return longDate.format(new Date(`${isoDate}T00:00:00Z`));
}

/** @returns today's date in UTC as YYYY-MM-DD */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
