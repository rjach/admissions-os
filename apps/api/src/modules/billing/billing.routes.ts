import {
  BillingCheckoutRequestSchema,
  BillingCheckoutSchema,
  BillingInvoiceDetailSchema,
  BillingInvoicePageSchema,
  BillingOverviewSchema,
  BillingPageQuerySchema,
  BillingPlanChangePageSchema,
  PlatformInvoiceParamsSchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import {
  listBillingInvoices,
  listBillingPlanChanges,
  readBillingInvoice,
  readBillingOverview,
  type PlanReads,
} from './billing.service';
import { readDodoCheckout, requestDodoCheckout } from './checkout.service';
import type { DodoSetup } from './dodo-setup';

export interface BillingDependencies {
  clock: Clock;
  /** Plans are global: the module gets lookups, never the global client. */
  plans: PlanReads;
  dodo: DodoSetup;
  /** The country packs: the VAT figure our invoices use, shown on the NPR rail. */
  packs: PackLibrary;
}

/**
 * `/billing`: the organisation's own billing page, for the owner and finance.
 * Reads, plus the owner's request for a Dodo checkout link. A suspended
 * organisation can still read and pay: paying is how it comes back.
 *
 * @returns The routes, for routes.ts
 */
export function billingRoutes({
  clock,
  plans,
  dodo,
  packs,
}: BillingDependencies): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/billing',
      action: 'billing.read',
      output: BillingOverviewSchema,
      handler: ({ db }) =>
        readBillingOverview(db, plans, { now: clock(), dodoOn: dodo.mode !== 'off', packs }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/billing/plan-changes',
      action: 'billing.read',
      input: { query: BillingPageQuerySchema },
      output: BillingPlanChangePageSchema,
      handler: ({ db, query }) => listBillingPlanChanges(db, plans.planNames, query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/billing/invoices',
      action: 'billing.read',
      input: { query: BillingPageQuerySchema },
      output: BillingInvoicePageSchema,
      handler: ({ db, query }) => listBillingInvoices(db, query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/billing/invoices/:invoiceId',
      action: 'billing.read',
      input: { params: PlatformInvoiceParamsSchema },
      output: BillingInvoiceDetailSchema,
      handler: ({ db, params }) => readBillingInvoice(db, params.invoiceId),
    }),
    tenantRoute({
      method: 'GET',
      url: '/billing/checkout',
      action: 'billing.checkout',
      output: BillingCheckoutSchema,
      // A live payment session for the owner's own card; support has no use for it.
      forbiddenForSupport: true,
      handler: ({ db }) => readDodoCheckout(db, { setup: dodo, now: clock() }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/billing/checkout',
      action: 'billing.checkout',
      output: BillingCheckoutRequestSchema,
      allowedWhileSuspended: true,
      audit: {
        action: 'billing.checkout_request',
        resource: (result) => ({ type: 'subscription', id: result.subscriptionId }),
      },
      handler: ({ db, actor, requestId }) =>
        requestDodoCheckout(db, actor, { setup: dodo, now: clock(), requestId }),
    }),
  ];
}
