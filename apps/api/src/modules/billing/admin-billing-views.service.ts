import type {
  AdminPlatformInvoiceDetail,
  AdminPlatformInvoiceListQuery,
  AdminPlatformInvoiceSummary,
  AdminTenantBilling,
  DodoMismatchReason,
  PlatformIssueWarning,
} from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { notFound } from '../../platform/errors';
import { planInForce, planNamesOf, RAIL_CURRENCY } from '../admin-billing';
import {
  CREDIT_NOTE_VIEW_FIELDS,
  INVOICE_DETAIL_FIELDS,
  INVOICE_SUMMARY_FIELDS,
  PAYMENT_VIEW_FIELDS,
  toInvoiceDetail,
  toInvoiceSummary,
} from './invoice-view';

/**
 * What the admin portal reads about our billing: invoices across
 * organisations (billing data, allowed for the admin), one invoice in full,
 * and one organisation's subscription beside what Dodo last told us.
 */

/** More than one invoice ever has; bounds the read. */
const MAX_RECORDS_PER_INVOICE = 100;

const toIso = (date: Date | null): string | null => (date ? date.toISOString() : null);

/**
 * Invoices newest first, across organisations or for one. There is no index
 * across organisations (every tenant index starts with orgId), so the list
 * walks IDs; fine for the number of invoices we issue.
 *
 * @param db - The admin client
 * @param query - Optional organisation, status and payment status, cursor and limit.
 *   A payment status lists issued invoices only: a draft is not "unpaid".
 */
export async function listPlatformInvoices(
  db: AdminTransaction,
  query: AdminPlatformInvoiceListQuery,
): Promise<{ items: AdminPlatformInvoiceSummary[]; nextCursor: string | null }> {
  // The admin client, not the tenant client: the admin chooses which organisation to look at.
  const { organisationId } = query;
  const rows = await db.platformInvoice.findMany({
    where: {
      ...(organisationId ? { orgId: organisationId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentStatus ? { status: 'issued', paymentStatus: query.paymentStatus } : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: { ...INVOICE_SUMMARY_FIELDS, orgId: true },
  });
  const page = rows.slice(0, query.limit);
  const organisationIds = [...new Set(page.map((row) => row.orgId))];
  const organisations = await db.organisation.findMany({
    where: { id: { in: organisationIds } },
    select: { id: true, name: true },
  });
  const nameById = new Map(
    organisations.map((organisation) => [organisation.id, organisation.name]),
  );
  return {
    items: page.map((row) => ({
      ...toInvoiceSummary(row),
      organisationId: row.orgId,
      organisationName: nameById.get(row.orgId) ?? '',
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * One invoice with its lines, payments and credit notes, draft or issued.
 *
 * @throws AppError not_found
 */
export async function readPlatformInvoice(
  db: AdminTransaction,
  invoiceId: string,
): Promise<AdminPlatformInvoiceDetail> {
  const invoice = await db.platformInvoice.findUnique({
    where: { id: invoiceId },
    select: {
      ...INVOICE_DETAIL_FIELDS,
      orgId: true,
      draftedByStaffId: true,
      issuedByStaffId: true,
      paidByStaffId: true,
    },
  });
  if (!invoice) throw notFound('Invoice', { invoiceId });
  const [organisation, issueWarnings, payments, creditNotes] = await Promise.all([
    db.organisation.findUnique({ where: { id: invoice.orgId }, select: { name: true } }),
    issueWarningsFor(db, invoice),
    db.platformPayment.findMany({
      where: { orgId: invoice.orgId, invoiceId },
      orderBy: { id: 'asc' },
      take: MAX_RECORDS_PER_INVOICE,
      select: PAYMENT_VIEW_FIELDS,
    }),
    db.platformCreditNote.findMany({
      where: { orgId: invoice.orgId, invoiceId },
      orderBy: { id: 'asc' },
      take: MAX_RECORDS_PER_INVOICE,
      select: CREDIT_NOTE_VIEW_FIELDS,
    }),
  ]);
  return {
    ...toInvoiceDetail(invoice, payments, creditNotes),
    organisationId: invoice.orgId,
    organisationName: organisation?.name ?? '',
    draftedByStaffId: invoice.draftedByStaffId,
    issuedByStaffId: invoice.issuedByStaffId,
    paidByStaffId: invoice.paidByStaffId,
    issueWarnings,
  };
}

/**
 * What finance should see before issuing a draft. The buyer's VAT number is read
 * from the same place issuing copies it from; a draft without one is still issued
 * if finance chooses, with no number printed.
 */
async function issueWarningsFor(
  db: AdminTransaction,
  invoice: { orgId: string; status: string },
): Promise<PlatformIssueWarning[]> {
  if (invoice.status !== 'draft') return [];
  const profile = await db.organisationProfile.findFirst({
    where: { orgId: invoice.orgId },
    select: { vatNumber: true },
  });
  return profile?.vatNumber ? [] : ['buyer_vat_number_missing'];
}

export interface DodoComparison {
  billingRail: 'npr' | 'dodo';
  dodoStatus: string | null;
  dodoProductId: string | null;
  dodoQuantity: number | null;
  dodoAmountMinor: number | null;
  /** The Dodo product of the plan in force here. */
  expectedProductId: string | null;
  /** Our per-branch price in force: the custom price while it lasts, else the plan's. */
  expectedUnitPriceMinor: number | null;
}

/**
 * Whether what Dodo bills differs from our subscription (docs/12, "Manual
 * plan changes"): another product than the plan in force, or another amount
 * than our per-branch price times the units Dodo bills. Nothing to compare
 * for the NPR rail or before Dodo has told us anything.
 *
 * Assumed from Dodo's documentation, unconfirmed against a real account:
 * `recurring_pre_tax_amount` is the whole recurring charge, after quantity.
 */
export function dodoMismatchOf(comparison: DodoComparison): DodoMismatchReason[] {
  if (comparison.billingRail !== 'dodo' || comparison.dodoStatus === null) return [];
  const reasons: DodoMismatchReason[] = [];
  if (comparison.dodoProductId !== comparison.expectedProductId) reasons.push('plan');
  const expectedAmount =
    comparison.expectedUnitPriceMinor === null || comparison.dodoQuantity === null
      ? null
      : comparison.expectedUnitPriceMinor * comparison.dodoQuantity;
  if (expectedAmount === null || comparison.dodoAmountMinor !== expectedAmount) {
    reasons.push('price');
  }
  return reasons;
}

/**
 * One organisation's subscription, the Dodo mirror and the mismatch warning.
 *
 * @throws AppError not_found for an unknown organisation
 */
export async function describeTenantBilling(
  db: AdminTransaction,
  organisationId: string,
  now: Date,
): Promise<AdminTenantBilling> {
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true },
  });
  if (!organisation) throw notFound('Organisation', { organisationId });
  const subscription = await db.subscription.findFirst({
    where: { orgId: organisationId },
    select: {
      planCode: true,
      status: true,
      billingRail: true,
      effectiveFrom: true,
      nextBillingDate: true,
      pendingPlanCode: true,
      customPriceMinorUnits: true,
      customPriceEndsAt: true,
      trialEndsAt: true,
      pilotEndsAt: true,
      dodoSubscriptionId: true,
      dodoStatus: true,
      dodoProductId: true,
      dodoQuantity: true,
      dodoAmountMinor: true,
      dodoCurrency: true,
      dodoNextBillingDate: true,
      dodoEventAt: true,
      dodoLastPaymentStatus: true,
      dodoLastPaymentAt: true,
    },
  });
  if (!subscription) {
    return {
      organisationId,
      subscription: null,
      dodo: null,
      dodoMismatch: false,
      dodoMismatchReasons: [],
    };
  }
  const plan = await db.plan.findUnique({
    where: { code: planInForce(subscription, now) },
    select: { priceMinorUnits: true, dodoProductId: true },
  });
  const customInForce =
    subscription.customPriceMinorUnits !== null &&
    (subscription.customPriceEndsAt?.getTime() ?? 0) > now.getTime();
  const reasons = dodoMismatchOf({
    billingRail: subscription.billingRail,
    dodoStatus: subscription.dodoStatus,
    dodoProductId: subscription.dodoProductId,
    dodoQuantity: subscription.dodoQuantity,
    dodoAmountMinor: subscription.dodoAmountMinor,
    expectedProductId: plan?.dodoProductId ?? null,
    expectedUnitPriceMinor: customInForce
      ? subscription.customPriceMinorUnits
      : (plan?.priceMinorUnits ?? null),
  });
  const showDodo = subscription.billingRail === 'dodo';
  const names = await planNamesOf(db, subscription);
  return {
    organisationId,
    subscription: {
      ...names,
      planCode: subscription.planCode,
      status: subscription.status,
      billingRail: subscription.billingRail,
      currency: RAIL_CURRENCY[subscription.billingRail],
      effectiveFrom: subscription.effectiveFrom.toISOString(),
      nextBillingDate: subscription.nextBillingDate.toISOString(),
      pendingPlanCode: subscription.pendingPlanCode,
      customPriceMinorUnits: subscription.customPriceMinorUnits,
      customPriceEndsAt: toIso(subscription.customPriceEndsAt),
      trialEndsAt: toIso(subscription.trialEndsAt),
      pilotEndsAt: toIso(subscription.pilotEndsAt),
    },
    dodo: showDodo
      ? {
          subscriptionId: subscription.dodoSubscriptionId,
          status: subscription.dodoStatus,
          productId: subscription.dodoProductId,
          quantity: subscription.dodoQuantity,
          amountMinor: subscription.dodoAmountMinor,
          currency: subscription.dodoCurrency,
          nextBillingDate: toIso(subscription.dodoNextBillingDate),
          lastEventAt: toIso(subscription.dodoEventAt),
          lastPaymentStatus: subscription.dodoLastPaymentStatus,
          lastPaymentAt: toIso(subscription.dodoLastPaymentAt),
        }
      : null,
    dodoMismatch: reasons.length > 0,
    dodoMismatchReasons: reasons,
  };
}
