import {
  FEE_CURRENCY,
  invoiceTotals,
  lineVatMinor,
  MAX_FEE_AMOUNT_MINOR,
  type FeeScheduleItem,
} from '@aos/shared';
import { parseMoneyToMinor } from './money';

/*
  The arithmetic of a quote (`docs/13-tools-hub.md`, "Quote builder"). VAT is
  worked out with the same function as an invoice, and amounts in different
  currencies are never added together.
*/

export interface QuoteFeeLine {
  id: string;
  name: string;
  amountMinor: number;
  vatMinor: number;
  refusalRefundBps: number;
}

/** A cost paid to someone other than the consultancy. */
export interface QuoteCost {
  label: string;
  amountMinor: number;
  currency: string;
  /** Where the amount came from, as printed under it. */
  note: string;
}

export interface QuoteTotal {
  currency: string;
  amountMinor: number;
}

/**
 * The chosen schedule items with their VAT, half up per line, as on an invoice.
 *
 * @param items - The chosen fees, in schedule order
 * @param rateBasisPoints - Null when the organisation charges no VAT
 */
export function quoteFeeLines(
  items: readonly FeeScheduleItem[],
  rateBasisPoints: number | null,
): QuoteFeeLine[] {
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    amountMinor: item.amountMinor,
    vatMinor:
      item.vatApplies && rateBasisPoints !== null
        ? lineVatMinor(item.amountMinor, rateBasisPoints)
        : 0,
    refusalRefundBps: item.refusalRefundBps,
  }));
}

/**
 * One total for each currency in the quote, the consultancy's currency first.
 *
 * @param fees - The consultancy's own fees, always in NPR
 * @param costs - Costs paid to others, each in its own currency
 */
export function quoteTotals(
  fees: readonly QuoteFeeLine[],
  costs: readonly QuoteCost[],
): QuoteTotal[] {
  const byCurrency = new Map<string, number>();
  const add = (currency: string, amountMinor: number) =>
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + amountMinor);
  if (fees.length > 0) add(FEE_CURRENCY, invoiceTotals(fees).totalMinor);
  for (const cost of costs) add(cost.currency, cost.amountMinor);
  return [...byCurrency].map(([currency, amountMinor]) => ({ currency, amountMinor }));
}

/**
 * An amount a person typed for a cost. Blank means the cost is left out.
 *
 * @returns The amount in minor units, null when blank, or the message to show
 */
export function readCost(text: string): { amountMinor: number | null } | { error: string } {
  const parsed = parseMoneyToMinor(text);
  if (!parsed.ok) {
    if (parsed.reason === 'empty') return { amountMinor: null };
    return { error: 'Write the amount, such as 25000.' };
  }
  if (parsed.minor > MAX_FEE_AMOUNT_MINOR) return { error: 'This amount is too large.' };
  return { amountMinor: parsed.minor === 0 ? null : parsed.minor };
}
