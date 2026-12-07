/**
 * Money as people type it and read it. Amounts are integer minor units
 * (paisa, cents) with a currency code; a float never holds a stored value
 * (code-standards.md). No money library: string handling and `Intl` do it.
 */

/** Both NPR and AUD have 100 minor units to the major unit. */
const MINOR_DIGITS = 2;
const MINOR_PER_MAJOR = 100n;
/** More whole digits than any amount we store, so the integer maths below stays exact. */
const MAX_WHOLE_DIGITS = 13;
/** Digits, optional thousands or lakh commas, optional decimals. */
const DECIMAL_TEXT = /^(\d+(?:,\d+)*)(?:\.(\d*))?$/;

export type MoneyParseFailure = 'empty' | 'format' | 'decimals' | 'too_large';

export type MoneyParse = { ok: true; minor: number } | { ok: false; reason: MoneyParseFailure };

/**
 * Reads an amount typed as decimal text, such as "12,00,000" or "12345.50",
 * as integer minor units. Spaces and grouping commas are ignored. No sign,
 * no exponent, at most two decimals.
 *
 * @param text - What the person typed
 * @returns The amount in minor units, or why it could not be read
 */
export function parseMoneyToMinor(text: string): MoneyParse {
  const compact = text.replace(/\s/g, '');
  if (compact === '') return { ok: false, reason: 'empty' };
  const match = DECIMAL_TEXT.exec(compact);
  if (!match) return { ok: false, reason: 'format' };
  const whole = (match[1] ?? '').replace(/,/g, '').replace(/^0+(?=\d)/, '');
  const fraction = match[2] ?? '';
  if (fraction.length > MINOR_DIGITS) return { ok: false, reason: 'decimals' };
  if (whole.length > MAX_WHOLE_DIGITS) return { ok: false, reason: 'too_large' };
  // BigInt keeps the multiplication exact; the result fits a safe integer by the digit cap.
  const minor = BigInt(whole) * MINOR_PER_MAJOR + BigInt(fraction.padEnd(MINOR_DIGITS, '0'));
  return { ok: true, minor: Number(minor) };
}

/**
 * Minor units as the decimal text a person would type, such as 1234550 as
 * "12345.50". Used to fill a form with a saved amount.
 */
export function minorToDecimalText(minor: number): string {
  const whole = Math.floor(minor / Number(MINOR_PER_MAJOR));
  const fraction = String(minor % Number(MINOR_PER_MAJOR)).padStart(MINOR_DIGITS, '0');
  return `${String(whole)}.${fraction}`;
}

// NPR is read with lakh and crore grouping in Nepal; AUD with thousands.
const LOCALE_BY_CURRENCY: Record<string, string> = { NPR: 'en-IN', AUD: 'en-AU' };
const DEFAULT_LOCALE = 'en-GB';

/**
 * An amount for reading, with its currency code first: "AUD 12,345.00",
 * "NPR 12,00,000.00". Display only; the division never feeds a stored value.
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
  return format.format(minor / Number(MINOR_PER_MAJOR)).replace(/\u00a0/g, ' ');
}

/**
 * The NPR to AUD rate as people read it, such as 8853 paisa per AUD as
 * "1 AUD = 88.53 NPR".
 */
export function formatRate(nprMinorPerAud: number): string {
  return `1 AUD = ${minorToDecimalText(nprMinorPerAud)} NPR`;
}
