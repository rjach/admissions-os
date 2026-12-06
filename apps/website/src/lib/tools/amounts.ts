const MINOR_UNITS_PER_MAJOR = 100;
const WHOLE_AMOUNT = /^\d{1,9}$/;
const DECIMAL = /^(\d{1,6})(?:\.(\d{1,4}))?$/;
const TEN_THOUSANDTHS = 10_000;

/** Commas and spaces people type as thousands separators. */
function stripGrouping(text: string): string {
  return text.replace(/[\s,]/g, '');
}

/**
 * Parses a whole amount typed by a person ("45,000") into minor units.
 *
 * @param text - what was typed
 * @returns integer minor units, or undefined when the text is not a whole amount
 */
export function parseWholeAmount(text: string): number | undefined {
  const cleaned = stripGrouping(text);
  if (!WHOLE_AMOUNT.test(cleaned)) return undefined;
  return Number(cleaned) * MINOR_UNITS_PER_MAJOR;
}

/**
 * Parses a whole count ("3").
 *
 * @param max - the largest count accepted
 * @returns the count, or undefined when it is not a whole number from 0 to max
 */
export function parseCount(text: string, max: number): number | undefined {
  const cleaned = stripGrouping(text);
  if (!/^\d{1,6}$/.test(cleaned)) return undefined;
  const count = Number(cleaned);
  return count <= max ? count : undefined;
}

/**
 * Parses a decimal such as an exchange rate ("91.25") or a percentage ("12.5") into an
 * integer number of ten-thousandths, so later arithmetic stays in integers.
 *
 * @returns ten-thousandths, or undefined when the text is not a positive decimal with up to 4 places
 */
export function parseDecimalTenThousandths(text: string): number | undefined {
  const match = DECIMAL.exec(stripGrouping(text));
  if (!match) return undefined;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(4, '0'));
  return whole * TEN_THOUSANDTHS + fraction;
}

/**
 * Multiplies an amount by a decimal held in ten-thousandths, rounding half up to a minor unit.
 *
 * @returns integer minor units
 */
export function multiplyByTenThousandths(amountMinor: number, factor: number): number {
  return Math.round((amountMinor * factor) / TEN_THOUSANDTHS);
}
