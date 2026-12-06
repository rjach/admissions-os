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
