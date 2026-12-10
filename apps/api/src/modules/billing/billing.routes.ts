import {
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

export interface BillingDependencies {
  clock: Clock;
  /** Plans are global: the module gets lookups, never the global client. */
  plans: PlanReads;
  /** The country packs: the VAT figure our invoices use, shown with the next bill. */
  packs: PackLibrary;
}

/**
 * `/billing`: the organisation's own billing page, for the owner and finance.
 * Reads only: we bill by hand (NPR invoices paid by bank transfer, recorded
 * by our finance staff). A suspended organisation can still read it.
 *
 * @returns The routes, for routes.ts
 */
export function billingRoutes({ clock, plans, packs }: BillingDependencies): RegisteredRoute[] {
  return [
    tenantRoute({
      method: 'GET',
      url: '/billing',
      action: 'billing.read',
      output: BillingOverviewSchema,
      handler: ({ db }) => readBillingOverview(db, plans, { now: clock(), packs }),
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
  ];
}
