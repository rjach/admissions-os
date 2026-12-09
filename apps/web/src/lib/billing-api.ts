import {
  BillingCheckoutSchema,
  BillingInvoiceDetailSchema,
  BillingInvoicePageSchema,
  BillingOverviewSchema,
  BillingPlanChangePageSchema,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  Reads for the organisation's billing page (Release 1, area 11): its plan,
  usage, plan changes, and Admissions OS's invoices to it. The one change,
  asking for a card payment page, is in billing-actions.ts.
*/

/** How often a card payment page being prepared is asked about. */
const CHECKOUT_POLL_MS = 2000;

export const billingKeys = {
  all: () => ['billing'] as const,
  overview: () => [...billingKeys.all(), 'overview'] as const,
  planChanges: () => [...billingKeys.all(), 'plan-changes'] as const,
  invoices: () => [...billingKeys.all(), 'invoices'] as const,
  invoice: (invoiceId: string) => [...billingKeys.invoices(), invoiceId] as const,
  checkout: () => [...billingKeys.all(), 'checkout'] as const,
};

export const billingOverviewQueryOptions = queryOptions({
  queryKey: billingKeys.overview(),
  queryFn: ({ signal }) => apiRequest('/billing', BillingOverviewSchema, { signal }),
});

/** Every plan change, newest first, a page at a time. */
export const billingPlanChangesQueryOptions = infiniteQueryOptions({
  queryKey: billingKeys.planChanges(),
  queryFn: ({ pageParam, signal }) =>
    apiRequest(
      withQuery('/billing/plan-changes', { cursor: pageParam }),
      BillingPlanChangePageSchema,
      {
        signal,
      },
    ),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});

/** Issued invoices, newest first, a page at a time. Drafts are never shown. */
export const billingInvoicesQueryOptions = infiniteQueryOptions({
  queryKey: billingKeys.invoices(),
  queryFn: ({ pageParam, signal }) =>
    apiRequest(withQuery('/billing/invoices', { cursor: pageParam }), BillingInvoicePageSchema, {
      signal,
    }),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});

/** One issued invoice with its lines, payments and credit notes, as it prints. */
export function billingInvoiceQueryOptions(invoiceId: string) {
  return queryOptions({
    queryKey: billingKeys.invoice(invoiceId),
    queryFn: ({ signal }) =>
      apiRequest(`/billing/invoices/${segment(invoiceId)}`, BillingInvoiceDetailSchema, { signal }),
  });
}

/**
 * Where the card payment page stands. Asked again every two seconds while it
 * is being prepared, and not at all otherwise.
 */
export const billingCheckoutQueryOptions = queryOptions({
  queryKey: billingKeys.checkout(),
  queryFn: ({ signal }) => apiRequest('/billing/checkout', BillingCheckoutSchema, { signal }),
  refetchInterval: (query) => (query.state.data?.state === 'pending' ? CHECKOUT_POLL_MS : false),
});

/**
 * Whether an address from the API is one to send the person to. The API
 * offers only Dodo's hosted page over HTTPS; anything else is not followed.
 *
 * @param address - The checkout URL the API returned
 */
export function isPaymentPageUrl(address: string): boolean {
  try {
    return new URL(address).protocol === 'https:';
  } catch {
    return false;
  }
}
