import {
  AdminPlatformInvoiceDetailSchema,
  AdminPlatformInvoiceListQuerySchema,
  AdminPlatformInvoicePageSchema,
  AdminTenantBillingSchema,
  DraftPlatformInvoiceBodySchema,
  FiscalYearListSchema,
  IssuePlatformCreditNoteBodySchema,
  OrganisationParamsSchema,
  PlatformCreditNoteResultSchema,
  PlatformInvoiceChangeResultSchema,
  PlatformInvoiceParamsSchema,
  PlatformPaymentResultSchema,
  PlatformVatRateSchema,
  ReasonOnlyBodySchema,
  RecordPlatformPaymentBodySchema,
  StartFiscalYearBodySchema,
  StartFiscalYearResultSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Clock } from '../../platform/auth/session';
import { adminRoute } from '../../platform/http/admin-route';
import type { RegisteredRoute } from '../../platform/http/route';
import {
  describeTenantBilling,
  listPlatformInvoices,
  readPlatformInvoice,
} from './admin-billing-views.service';
import { retryableBillingChange } from './billing-change';
import { listFiscalYears, startFiscalYear } from './fiscal-years.service';
import { readPlatformVatRate } from './platform-vat';
import {
  discardPlatformInvoice,
  draftPlatformInvoice,
  issuePlatformCreditNote,
  issuePlatformInvoice,
  markPlatformInvoicePaid,
  recordPlatformPayment,
  type InvoiceChange,
  type PlatformInvoicing,
} from './platform-invoices.service';

export interface AdminInvoiceDependencies {
  clock: Clock;
  packs: PackLibrary;
  /** Our seller and bank details, the payment term and the accountant's sign-off. */
  invoicing: PlatformInvoicing;
}

const organisationTarget = (result: { organisationId: string }) => ({
  type: 'organisation',
  id: result.organisationId,
});

// The tenant sees each issued invoice, payment and credit note in its own audit log, as support.
const invoiceCopy = (result: InvoiceChange) => ({
  orgId: result.organisationId,
  resourceType: 'platform_invoice',
  resourceId: result.invoiceId,
});
const paymentCopy = (result: InvoiceChange & { paymentId: string }) => ({
  orgId: result.organisationId,
  resourceType: 'platform_payment',
  resourceId: result.paymentId,
});
const creditNoteCopy = (result: InvoiceChange & { creditNoteId: string }) => ({
  orgId: result.organisationId,
  resourceType: 'platform_credit_note',
  resourceId: result.creditNoteId,
});

/**
 * Our invoices to consultancies (NPR rail), from the admin portal: platform
 * owner and finance. Every change needs a reason and writes an admin audit
 * event; issuing, payments and credit notes are copied to the tenant's log.
 *
 * @returns The routes, for routes.ts
 */
export function adminInvoiceRoutes(dependencies: AdminInvoiceDependencies): RegisteredRoute[] {
  const { clock, packs, invoicing } = dependencies;
  const reads = [
    adminRoute({
      method: 'GET',
      url: '/admin/platform-invoices',
      action: 'billing.read',
      input: { query: AdminPlatformInvoiceListQuerySchema },
      output: AdminPlatformInvoicePageSchema,
      handler: ({ db, query }) => listPlatformInvoices(db, query),
    }),
    adminRoute({
      method: 'GET',
      url: '/admin/platform-invoices/:invoiceId',
      action: 'billing.read',
      input: { params: PlatformInvoiceParamsSchema },
      output: AdminPlatformInvoiceDetailSchema,
      handler: ({ db, params }) => readPlatformInvoice(db, params.invoiceId),
    }),
    adminRoute({
      method: 'GET',
      url: '/admin/tenants/:organisationId/billing',
      action: 'billing.read',
      input: { params: OrganisationParamsSchema },
      output: AdminTenantBillingSchema,
      handler: ({ db, params }) => describeTenantBilling(db, params.organisationId, clock()),
    }),
    adminRoute({
      method: 'GET',
      url: '/admin/platform-vat',
      action: 'billing.read',
      output: PlatformVatRateSchema,
      // The pack is loaded at start-up; reading it touches no database.
      handler: () => Promise.resolve(readPlatformVatRate(packs)),
    }),
    adminRoute({
      method: 'GET',
      url: '/admin/fiscal-years',
      action: 'billing.read',
      output: FiscalYearListSchema,
      handler: ({ db }) => listFiscalYears(db),
    }),
  ];

  const invoiceChanges = [
    adminRoute({
      method: 'POST',
      url: '/admin/tenants/:organisationId/platform-invoices',
      action: 'billing.manage',
      input: { params: OrganisationParamsSchema, body: DraftPlatformInvoiceBodySchema },
      output: PlatformInvoiceChangeResultSchema,
      audit: { action: 'platform_invoice.draft', target: organisationTarget },
      handler: ({ db, actor, params, body }) =>
        draftPlatformInvoice(db, body, {
          organisationId: params.organisationId,
          staffId: actor.staffId,
          now: clock(),
          packs,
        }),
    }),
    adminRoute({
      method: 'POST',
      url: '/admin/platform-invoices/:invoiceId/issue',
      action: 'billing.manage',
      input: { params: PlatformInvoiceParamsSchema, body: ReasonOnlyBodySchema },
      output: PlatformInvoiceChangeResultSchema,
      audit: {
        action: 'platform_invoice.issue',
        target: organisationTarget,
        tenantCopy: invoiceCopy,
      },
      handler: ({ db, actor, params }) =>
        retryableBillingChange(() =>
          issuePlatformInvoice(db, params.invoiceId, {
            staffId: actor.staffId,
            now: clock(),
            packs,
            invoicing,
          }),
        ),
    }),
    adminRoute({
      method: 'POST',
      url: '/admin/platform-invoices/:invoiceId/discard',
      action: 'billing.manage',
      input: { params: PlatformInvoiceParamsSchema, body: ReasonOnlyBodySchema },
      output: PlatformInvoiceChangeResultSchema,
      audit: { action: 'platform_invoice.discard', target: organisationTarget },
      handler: ({ db, actor, params }) =>
        retryableBillingChange(() =>
          discardPlatformInvoice(db, params.invoiceId, { staffId: actor.staffId, now: clock() }),
        ),
    }),
    adminRoute({
      method: 'POST',
      url: '/admin/platform-invoices/:invoiceId/payments',
      action: 'billing.manage',
      input: { params: PlatformInvoiceParamsSchema, body: RecordPlatformPaymentBodySchema },
      output: PlatformPaymentResultSchema,
      audit: {
        action: 'platform_payment.record',
        target: organisationTarget,
        tenantCopy: paymentCopy,
      },
      handler: ({ db, actor, params, body }) =>
        retryableBillingChange(() =>
          recordPlatformPayment(db, params.invoiceId, body, {
            staffId: actor.staffId,
            now: clock(),
          }),
        ),
    }),
    adminRoute({
      method: 'POST',
      url: '/admin/platform-invoices/:invoiceId/mark-paid',
      action: 'billing.manage',
      input: { params: PlatformInvoiceParamsSchema, body: ReasonOnlyBodySchema },
      output: PlatformInvoiceChangeResultSchema,
      audit: { action: 'platform_invoice.mark_paid', target: organisationTarget },
      handler: ({ db, actor, params }) =>
        retryableBillingChange(() =>
          markPlatformInvoicePaid(db, params.invoiceId, { staffId: actor.staffId, now: clock() }),
        ),
    }),
    adminRoute({
      method: 'POST',
      url: '/admin/platform-invoices/:invoiceId/credit-notes',
      action: 'billing.manage',
      input: { params: PlatformInvoiceParamsSchema, body: IssuePlatformCreditNoteBodySchema },
      output: PlatformCreditNoteResultSchema,
      audit: {
        action: 'platform_credit_note.issue',
        target: organisationTarget,
        tenantCopy: creditNoteCopy,
      },
      handler: ({ db, actor, params, body }) =>
        retryableBillingChange(() =>
          issuePlatformCreditNote(db, params.invoiceId, body, {
            staffId: actor.staffId,
            now: clock(),
            invoicing,
          }),
        ),
    }),
  ];

  const startFiscalYearRoute = adminRoute({
    method: 'POST',
    url: '/admin/fiscal-years',
    action: 'fiscal_year.start',
    input: { body: StartFiscalYearBodySchema },
    output: StartFiscalYearResultSchema,
    audit: {
      action: 'fiscal_year.start',
      target: (result) => ({ type: 'fiscal_year', id: result.fiscalYearLabel }),
    },
    handler: ({ db, body }) => retryableBillingChange(() => startFiscalYear(db, body)),
  });

  return [...reads, ...invoiceChanges, startFiscalYearRoute];
}
