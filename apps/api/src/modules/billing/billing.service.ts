import {
  PLATFORM_CURRENCY,
  type BillingInvoiceDetail,
  type BillingInvoiceSummary,
  type BillingOverview,
  type BillingPageQuery,
  type BillingPlanChange,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';
import { planInForce } from '../admin-billing';
import {
  CREDIT_NOTE_VIEW_FIELDS,
  INVOICE_DETAIL_FIELDS,
  INVOICE_SUMMARY_FIELDS,
  PAYMENT_VIEW_FIELDS,
  toInvoiceDetail,
  toInvoiceSummary,
} from './invoice-view';
import { readPlatformVatRate } from './platform-vat';

/**
 * The organisation's own billing page (owner and finance): its plan, usage,
 * plan changes, and the invoices we issued to it with their payments and
 * credit notes. Reads only, through the tenant client, so another
 * organisation's records are never reached. Drafts and discarded invoices
 * are ours and never shown.
 */

/** A plan as the billing page shows it. Plans are global, read through a lookup server.ts builds. */
export interface PlanFacts {
  code: string;
  name: string;
  priceMinorUnits: number;
  currency: string;
  interval: 'month' | 'year';
  includedSeats: number | null;
  includedFilesPerMonth: number | null;
}

export type PlanLookup = (code: string) => Promise<PlanFacts | null>;

/** Display names by plan code, read in one query. A code with no plan is missing from the map. */
export type PlanNameLookup = (codes: readonly string[]) => Promise<ReadonlyMap<string, string>>;

/** How the billing page reads global plans. */
export interface PlanReads {
  findPlan: PlanLookup;
  planNames: PlanNameLookup;
}

const MAX_RECORDS_PER_INVOICE = 100;
const OPEN_BRANCH = { OR: [{ closedAt: { isSet: false } }, { closedAt: null }] };

const toIso = (date: Date | null): string | null => (date ? date.toISOString() : null);

const nameOf = (names: ReadonlyMap<string, string>, code: string | null): string | null =>
  code === null ? null : (names.get(code) ?? null);

/**
 * The plan in force, the subscription with its plan names, usage, and the
 * VAT rate our invoices use.
 *
 * @param plans - Reads global plans: the one in force, and names by code
 * @param context - `now` decides which plan is in force; `packs` holds the VAT figure, read as
 *   our invoices read it
 * @throws Error when the `np` pack is missing (a deployment fault, caught by the pack test)
 */
export async function readBillingOverview(
  db: TenantTransaction,
  plans: PlanReads,
  context: { now: Date; packs: PackLibrary },
): Promise<BillingOverview> {
  const [subscription, activeMembers, openBranches] = await Promise.all([
    db.subscription.findFirst({
      select: {
        planCode: true,
        status: true,
        effectiveFrom: true,
        nextBillingDate: true,
        pendingPlanCode: true,
        customPriceMinorUnits: true,
        customPriceEndsAt: true,
        trialEndsAt: true,
        pilotEndsAt: true,
      },
    }),
    db.membership.count({ where: { status: 'active' } }),
    db.branch.count({ where: OPEN_BRANCH }),
  ]);
  const usage = { activeMembers, openBranches };
  if (!subscription) {
    return { plan: null, subscription: null, usage, vat: null };
  }
  const [plan, names] = await Promise.all([
    plans.findPlan(planInForce(subscription, context.now)),
    plans.planNames(
      subscription.pendingPlanCode
        ? [subscription.planCode, subscription.pendingPlanCode]
        : [subscription.planCode],
    ),
  ]);
  return {
    plan: plan
      ? {
          code: plan.code,
          name: plan.name,
          priceMinorUnits: plan.priceMinorUnits,
          currency: plan.currency,
          interval: plan.interval,
          includedSeats: plan.includedSeats,
          includedFilesPerMonth: plan.includedFilesPerMonth,
        }
      : null,
    subscription: {
      planCode: subscription.planCode,
      planName: nameOf(names, subscription.planCode),
      status: subscription.status,
      currency: PLATFORM_CURRENCY,
      effectiveFrom: subscription.effectiveFrom.toISOString(),
      nextBillingDate: subscription.nextBillingDate.toISOString(),
      pendingPlanCode: subscription.pendingPlanCode,
      pendingPlanName: nameOf(names, subscription.pendingPlanCode),
      customPriceMinorUnits: subscription.customPriceMinorUnits,
      customPriceEndsAt: toIso(subscription.customPriceEndsAt),
      trialEndsAt: toIso(subscription.trialEndsAt),
      pilotEndsAt: toIso(subscription.pilotEndsAt),
    },
    usage,
    vat: readPlatformVatRate(context.packs),
  };
}

/**
 * The organisation's plan changes, newest first, with each plan's name. Every
 * one is shown as made by Admissions OS support; the staff member and our
 * internal reason are not shown.
 *
 * @param planNames - Names for the page's plan codes, read in one query
 */
export async function listBillingPlanChanges(
  db: TenantTransaction,
  planNames: PlanNameLookup,
  query: BillingPageQuery,
): Promise<{ items: BillingPlanChange[]; nextCursor: string | null }> {
  const rows = await db.planChange.findMany({
    where: query.cursor ? { id: { lt: query.cursor } } : {},
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: {
      id: true,
      kind: true,
      fromPlanCode: true,
      toPlanCode: true,
      effect: true,
      effectiveFrom: true,
      customPriceMinorUnits: true,
      customPriceEndsAt: true,
      pilotEndsAt: true,
      at: true,
    },
  });
  const page = rows.slice(0, query.limit);
  const names = await planNames(
    page.flatMap((row) =>
      row.fromPlanCode ? [row.fromPlanCode, row.toPlanCode] : [row.toPlanCode],
    ),
  );
  return {
    items: page.map((row) => ({
      ...row,
      fromPlanName: nameOf(names, row.fromPlanCode),
      toPlanName: nameOf(names, row.toPlanCode),
      effectiveFrom: row.effectiveFrom.toISOString(),
      customPriceEndsAt: toIso(row.customPriceEndsAt),
      pilotEndsAt: toIso(row.pilotEndsAt),
      at: row.at.toISOString(),
      changedBy: 'admissions_os_support' as const,
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/** The invoices we issued to the organisation, newest first. */
export async function listBillingInvoices(
  db: TenantTransaction,
  query: BillingPageQuery,
): Promise<{ items: BillingInvoiceSummary[]; nextCursor: string | null }> {
  const rows = await db.platformInvoice.findMany({
    where: { status: 'issued', ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: INVOICE_SUMMARY_FIELDS,
  });
  const page = rows.slice(0, query.limit);
  return {
    items: page.map(toInvoiceSummary),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * One issued invoice with what the printable view needs. A draft, a
 * discarded invoice or another organisation's invoice is not found.
 *
 * @throws AppError not_found
 */
export async function readBillingInvoice(
  db: TenantTransaction,
  invoiceId: string,
): Promise<BillingInvoiceDetail> {
  const invoice = await db.platformInvoice.findFirst({
    where: { id: invoiceId, status: 'issued' },
    select: INVOICE_DETAIL_FIELDS,
  });
  if (!invoice) throw notFound('Invoice', { invoiceId });
  const [payments, creditNotes] = await Promise.all([
    db.platformPayment.findMany({
      where: { invoiceId },
      orderBy: { id: 'asc' },
      take: MAX_RECORDS_PER_INVOICE,
      select: PAYMENT_VIEW_FIELDS,
    }),
    db.platformCreditNote.findMany({
      where: { invoiceId },
      orderBy: { id: 'asc' },
      take: MAX_RECORDS_PER_INVOICE,
      select: CREDIT_NOTE_VIEW_FIELDS,
    }),
  ]);
  return toInvoiceDetail(invoice, payments, creditNotes);
}
