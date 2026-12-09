import type { BillingCheckout, BillingCheckoutRequest } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob, latestJobOn } from '../../platform/jobs';
import { BILLING_DODO_CHECKOUT_JOB } from './billing-job-kinds';
import { DODO_UNAVAILABLE_MESSAGE, type DodoSetup } from './dodo-setup';

/**
 * The owner's "pay by card" link on the Dodo rail. Calling Dodo is a vendor
 * call, so it runs as a job (`billing.dodo_checkout`); the page asks again
 * until the link is ready. The link is Dodo's hosted page, returned by Dodo's
 * API and checked to be on Dodo's domain, never a URL from the request.
 */

/** Dodo's sessions last 24 hours (Checkout Sessions, read 10 December 2026); offer one for less. */
const CHECKOUT_LINK_LIFETIME_MS = 23 * 60 * 60 * 1000;
const PENDING_JOB_STATUSES = new Set(['queued', 'running']);

function assertDodoOn(setup: DodoSetup): void {
  if (setup.mode === 'off') {
    throw new AppError('unavailable', DODO_UNAVAILABLE_MESSAGE, {
      issues: [{ path: 'dodo', message: 'dodo_unavailable' }],
    });
  }
}

async function requireDodoSubscription(db: TenantTransaction) {
  const subscription = await db.subscription.findFirst({
    select: { id: true, billingRail: true, dodoCheckoutUrl: true, dodoCheckoutCreatedAt: true },
  });
  if (!subscription) throw notFound('Subscription');
  if (subscription.billingRail !== 'dodo') {
    throw new AppError('conflict', 'Your organisation pays by NPR invoice, not through Dodo', {
      issues: [{ path: 'billing_rail', message: 'npr' }],
    });
  }
  return subscription;
}

/**
 * Asks for a new checkout link. A request already in progress is not repeated.
 *
 * @returns The state, `pending` until the job has the link
 * @throws AppError unavailable while Dodo is off; not_found without a subscription;
 *   conflict on the NPR rail
 */
export async function requestDodoCheckout(
  db: TenantTransaction,
  actor: Actor,
  context: { setup: DodoSetup; now: Date; requestId: string },
): Promise<BillingCheckoutRequest> {
  assertDodoOn(context.setup);
  const subscription = await requireDodoSubscription(db);
  const pending = { state: 'pending' as const, checkoutUrl: null, subscriptionId: subscription.id };
  const latest = await latestJobOn(db, BILLING_DODO_CHECKOUT_JOB, subscription.id);
  if (latest && PENDING_JOB_STATUSES.has(latest.status)) return pending;
  // A link is single use; asking again replaces it.
  await db.subscription.update({
    where: { id: subscription.id },
    data: { dodoCheckoutUrl: null, dodoCheckoutCreatedAt: null },
    select: { id: true },
  });
  await enqueueJob(
    db,
    { orgId: actor.orgId, userId: actor.userId, requestId: context.requestId },
    BILLING_DODO_CHECKOUT_JOB,
    { subscriptionId: subscription.id },
    context.now,
  );
  return pending;
}

/**
 * The state of the latest checkout request, and the link once it is ready
 * and still fresh.
 *
 * @throws AppError unavailable while Dodo is off; not_found; conflict on the NPR rail
 */
export async function readDodoCheckout(
  db: TenantTransaction,
  context: { setup: DodoSetup; now: Date },
): Promise<BillingCheckout> {
  assertDodoOn(context.setup);
  const subscription = await requireDodoSubscription(db);
  const latest = await latestJobOn(db, BILLING_DODO_CHECKOUT_JOB, subscription.id);
  if (!latest) return { state: 'none', checkoutUrl: null };
  if (PENDING_JOB_STATUSES.has(latest.status)) return { state: 'pending', checkoutUrl: null };
  if (latest.status === 'failed') return { state: 'failed', checkoutUrl: null };
  const { dodoCheckoutUrl: url, dodoCheckoutCreatedAt: createdAt } = subscription;
  const fresh =
    createdAt !== null && context.now.getTime() - createdAt.getTime() < CHECKOUT_LINK_LIFETIME_MS;
  return url && fresh ? { state: 'ready', checkoutUrl: url } : { state: 'none', checkoutUrl: null };
}
