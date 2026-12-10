import {
  PLATFORM_CURRENCY,
  type AdminPlatformInvoiceDetail,
  type AdminPlatformInvoiceListQuery,
  type AdminPlatformInvoiceSummary,
  type AdminTenantBilling,
  type PlatformIssueWarning,
} from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { notFound } from '../../platform/errors';
import { planNamesOf } from '../admin-billing';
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
 * and one organisation's subscription.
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

/**
 * One organisation's subscription, with its plan names.
 *
 * @throws AppError not_found for an unknown organisation
 */
export async function describeTenantBilling(
  db: AdminTransaction,
  organisationId: string,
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
      effectiveFrom: true,
      nextBillingDate: true,
      pendingPlanCode: true,
      customPriceMinorUnits: true,
      customPriceEndsAt: true,
      trialEndsAt: true,
      pilotEndsAt: true,
    },
  });
  if (!subscription) return { organisationId, subscription: null };
  const names = await planNamesOf(db, subscription);
  return {
    organisationId,
    subscription: {
      ...names,
      planCode: subscription.planCode,
      status: subscription.status,
      currency: PLATFORM_CURRENCY,
      effectiveFrom: subscription.effectiveFrom.toISOString(),
      nextBillingDate: subscription.nextBillingDate.toISOString(),
      pendingPlanCode: subscription.pendingPlanCode,
      customPriceMinorUnits: subscription.customPriceMinorUnits,
      customPriceEndsAt: toIso(subscription.customPriceEndsAt),
      trialEndsAt: toIso(subscription.trialEndsAt),
      pilotEndsAt: toIso(subscription.pilotEndsAt),
    },
  };
}
