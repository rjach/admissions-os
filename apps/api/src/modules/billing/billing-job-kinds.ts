import { defineJob } from '../../platform/jobs';

/** One stored Dodo event: applies it to the organisation's subscription mirror. */
export const BILLING_DODO_EVENT_JOB = defineJob({
  kind: 'billing.dodo_event',
  payloadIds: ['billingEventId'],
  resourceType: 'billing_event',
  resourceKey: 'billingEventId',
  maxAttempts: 5,
  // Paying is how a suspended organisation comes back (docs/12-platform-admin.md, "Suspension").
  runsWhileSuspended: true,
});

/** One checkout an owner asked for: creates the Dodo customer if needed, then the checkout. */
export const BILLING_DODO_CHECKOUT_JOB = defineJob({
  kind: 'billing.dodo_checkout',
  payloadIds: ['subscriptionId'],
  resourceType: 'subscription',
  resourceKey: 'subscriptionId',
  maxAttempts: 3,
  // Paying is how a suspended organisation comes back (docs/12-platform-admin.md, "Suspension").
  runsWhileSuspended: true,
});
