import {
  AdminPlatformInvoiceDetailSchema,
  AdminPlatformInvoicePageSchema,
  AdminTenantBillingSchema,
  FiscalYearListSchema,
  PlatformCreditNoteResultSchema,
  PlatformInvoiceChangeResultSchema,
  PlatformPaymentResultSchema,
  PlatformVatRateSchema,
  StartFiscalYearResultSchema,
  type PlatformInvoiceStatus,
  type PlatformPaymentStatus,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { firstPage, nextPage, post, queryString } from './admin-api';
import { apiRequest } from './api-client';

/**
 * Our billing of consultancies, as TanStack Query definitions and changes:
 * invoices across tenants, one invoice, one tenant's subscription beside the
 * Dodo mirror, and the fiscal year number series.
 */

export interface InvoiceFilters {
  organisationId?: string | undefined;
  status?: PlatformInvoiceStatus | undefined;
  /** Issued invoices only; the API refuses it with a draft or discarded status. */
  paymentStatus?: PlatformPaymentStatus | undefined;
}

export const billingKeys = {
  invoiceLists: ['admin', 'billing', 'invoices', 'list'] as const,
  invoices: (filters: InvoiceFilters) =>
    [
      'admin',
      'billing',
      'invoices',
      'list',
      filters.organisationId ?? '',
      filters.status ?? '',
      filters.paymentStatus ?? '',
    ] as const,
  invoice: (invoiceId: string) => ['admin', 'billing', 'invoices', 'detail', invoiceId] as const,
  tenantBilling: (organisationId: string) =>
    ['admin', 'billing', 'tenant', organisationId] as const,
  fiscalYears: ['admin', 'billing', 'fiscal-years'] as const,
  vatRate: ['admin', 'billing', 'vat-rate'] as const,
};

export const invoicesQuery = (filters: InvoiceFilters) =>
  infiniteQueryOptions({
    queryKey: billingKeys.invoices(filters),
    initialPageParam: firstPage,
    getNextPageParam: nextPage,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(
        `/admin/platform-invoices${queryString({ ...filters, cursor: pageParam })}`,
        AdminPlatformInvoicePageSchema,
        { signal },
      ),
  });

export const invoiceQuery = (invoiceId: string) =>
  queryOptions({
    queryKey: billingKeys.invoice(invoiceId),
    queryFn: ({ signal }) =>
      apiRequest(`/admin/platform-invoices/${invoiceId}`, AdminPlatformInvoiceDetailSchema, {
        signal,
      }),
  });

export const tenantBillingQuery = (organisationId: string) =>
  queryOptions({
    queryKey: billingKeys.tenantBilling(organisationId),
    queryFn: ({ signal }) =>
      apiRequest(`/admin/tenants/${organisationId}/billing`, AdminTenantBillingSchema, { signal }),
  });

/** The VAT rate and pack version our invoices are priced at today. */
export const platformVatQuery = queryOptions({
  queryKey: billingKeys.vatRate,
  queryFn: ({ signal }) => apiRequest('/admin/platform-vat', PlatformVatRateSchema, { signal }),
});

export const fiscalYearsQuery = queryOptions({
  queryKey: billingKeys.fiscalYears,
  queryFn: ({ signal }) => apiRequest('/admin/fiscal-years', FiscalYearListSchema, { signal }),
});

const invoicePath = (invoiceId: string, action: string) =>
  `/admin/platform-invoices/${invoiceId}/${action}`;

export const billingChanges = {
  draftInvoice: (organisationId: string, body: unknown) =>
    post(
      `/admin/tenants/${organisationId}/platform-invoices`,
      PlatformInvoiceChangeResultSchema,
      body,
    ),
  issueInvoice: (invoiceId: string, body: unknown) =>
    post(invoicePath(invoiceId, 'issue'), PlatformInvoiceChangeResultSchema, body),
  discardInvoice: (invoiceId: string, body: unknown) =>
    post(invoicePath(invoiceId, 'discard'), PlatformInvoiceChangeResultSchema, body),
  recordPayment: (invoiceId: string, body: unknown) =>
    post(invoicePath(invoiceId, 'payments'), PlatformPaymentResultSchema, body),
  markPaid: (invoiceId: string, body: unknown) =>
    post(invoicePath(invoiceId, 'mark-paid'), PlatformInvoiceChangeResultSchema, body),
  issueCreditNote: (invoiceId: string, body: unknown) =>
    post(invoicePath(invoiceId, 'credit-notes'), PlatformCreditNoteResultSchema, body),
  startFiscalYear: (body: unknown) =>
    post('/admin/fiscal-years', StartFiscalYearResultSchema, body),
};
