import { DODO_SUBSCRIPTION_STATUSES } from '@aos/shared';
import { z } from 'zod';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { enqueueJob } from '../../platform/jobs';
import { BILLING_DODO_EVENT_JOB } from './billing-job-kinds';
import { DODO_ORGANISATION_METADATA_KEY } from './dodo-gateway';
import { isDodoEventId } from './dodo-signature';

/**
 * Reading and storing one signed Dodo delivery (Standard Webhooks; payload
 * `{ business_id, type, timestamp, data }`, docs.dodopayments.com "Webhooks",
 * read 10 December 2026). `data` for subscription events is Dodo's
 * Subscription object, for payment events its Payment object; both carry
 * `customer.customer_id` and `customer.metadata`, where our organisation ID
 * sits because we put it there when we created the customer.
 *
 * Only the fields we use are read and kept. The customer's name and email,
 * which Dodo also sends, are never stored or logged.
 */

export const DODO_PROVIDER = 'dodo';

/** Events that change the subscription mirror. */
const SUBSCRIPTION_EVENT_TYPES = new Set([
  'subscription.active',
  'subscription.renewed',
  'subscription.on_hold',
  'subscription.cancelled',
  'subscription.failed',
  'subscription.updated',
  'subscription.plan_changed',
  'subscription.past_due',
  'subscription.paused',
  'subscription.unpaused',
  'subscription.expired',
]);
/** Events that record the latest payment. */
const PAYMENT_EVENT_TYPES = new Set(['payment.succeeded', 'payment.failed']);
const PAYMENT_STATUS_BY_TYPE: Record<string, 'succeeded' | 'failed'> = {
  'payment.succeeded': 'succeeded',
  'payment.failed': 'failed',
};

const DODO_ID = z.string().regex(/^[A-Za-z0-9_]{1,128}$/);
const OBJECT_ID = /^[0-9a-f]{24}$/;
const Timestamp = z
  .string()
  .max(64)
  .refine((value) => !Number.isNaN(Date.parse(value)))
  .transform((value) => new Date(value));

const CustomerSchema = z.object({
  customer_id: DODO_ID,
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

const SubscriptionDataSchema = z.object({
  subscription_id: DODO_ID,
  status: z.enum(DODO_SUBSCRIPTION_STATUSES),
  product_id: DODO_ID,
  quantity: z.number().int().min(0).max(1_000_000),
  recurring_pre_tax_amount: z.number().int().min(0),
  currency: z.string().regex(/^[A-Z]{3}$/),
  next_billing_date: Timestamp,
  customer: CustomerSchema,
});

const PaymentDataSchema = z.object({
  subscription_id: DODO_ID.nullish(),
  customer: CustomerSchema,
});

const EnvelopeSchema = z.object({
  type: z.string().max(64),
  timestamp: Timestamp,
  data: z.unknown(),
});

/** One event as we keep it. */
export type DodoEvent =
  | {
      kind: 'subscription';
      type: string;
      occurredAt: Date;
      customerId: string;
      organisationId: string | null;
      subscriptionId: string;
      status: (typeof DODO_SUBSCRIPTION_STATUSES)[number];
      productId: string;
      quantity: number;
      amountMinor: number;
      currency: string;
      nextBillingDate: Date;
    }
  | {
      kind: 'payment';
      type: string;
      occurredAt: Date;
      customerId: string;
      organisationId: string | null;
      subscriptionId: string | null;
      paymentStatus: 'succeeded' | 'failed';
    };

function parseJson(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return undefined;
  }
}

function organisationOf(customer: z.infer<typeof CustomerSchema>): string | null {
  const value = customer.metadata?.[DODO_ORGANISATION_METADATA_KEY];
  return typeof value === 'string' && OBJECT_ID.test(value) ? value : null;
}

/**
 * Reads the events we handle. Anything else, or anything malformed, is null.
 *
 * @param rawBody - The body, signature already checked
 */
export function parseDodoEvent(rawBody: Buffer): DodoEvent | null {
  const envelope = EnvelopeSchema.safeParse(parseJson(rawBody));
  if (!envelope.success) return null;
  const { type, timestamp: occurredAt, data } = envelope.data;
  if (SUBSCRIPTION_EVENT_TYPES.has(type)) {
    const parsed = SubscriptionDataSchema.safeParse(data);
    if (!parsed.success) return null;
    const subscription = parsed.data;
    return {
      kind: 'subscription',
      type,
      occurredAt,
      customerId: subscription.customer.customer_id,
      organisationId: organisationOf(subscription.customer),
      subscriptionId: subscription.subscription_id,
      status: subscription.status,
      productId: subscription.product_id,
      quantity: subscription.quantity,
      amountMinor: subscription.recurring_pre_tax_amount,
      currency: subscription.currency,
      nextBillingDate: subscription.next_billing_date,
    };
  }
  const paymentStatus = PAYMENT_STATUS_BY_TYPE[type];
  if (PAYMENT_EVENT_TYPES.has(type) && paymentStatus) {
    const parsed = PaymentDataSchema.safeParse(data);
    if (!parsed.success) return null;
    return {
      kind: 'payment',
      type,
      occurredAt,
      customerId: parsed.data.customer.customer_id,
      organisationId: organisationOf(parsed.data.customer),
      subscriptionId: parsed.data.subscription_id ?? null,
      paymentStatus,
    };
  }
  return null;
}

/**
 * The organisation a signed delivery names, for the webhook pipeline. A claim
 * to check against the organisation's own Dodo IDs, never proof.
 *
 * @param rawBody - The body, signature already checked
 */
export function organisationInDodoEvent(rawBody: Buffer): string | null {
  return parseDodoEvent(rawBody)?.organisationId ?? null;
}

/** What became of one delivery. Codes only, for the log line. */
export type DodoReceipt =
  | 'accepted'
  | 'repeat'
  | 'unhandled'
  | 'missing_event_id'
  | 'unknown_customer'
  | 'unknown_subscription';

/**
 * Stores a signed delivery for this organisation and queues `billing.dodo_event`,
 * so the answer goes back to Dodo at once. Nothing is stored unless the
 * customer, and the subscription once we know it, are this organisation's own;
 * a delivery ID already stored is a repeat and is ignored.
 *
 * @param db - The tenant client in the request's transaction
 * @param actor - The organisation's system actor, from the webhook pipeline
 * @param delivery - The raw body, the delivery ID header, the request and the time
 */
export async function receiveDodoEvent(
  db: TenantTransaction,
  actor: Actor,
  delivery: { rawBody: Buffer; eventId: string | undefined; requestId: string; now: Date },
): Promise<DodoReceipt> {
  const event = parseDodoEvent(delivery.rawBody);
  if (!event) return 'unhandled';
  if (!isDodoEventId(delivery.eventId)) return 'missing_event_id';
  const subscription = await db.subscription.findFirst({
    select: { billingRail: true, dodoCustomerId: true, dodoSubscriptionId: true },
  });
  if (
    subscription?.billingRail !== 'dodo' ||
    subscription.dodoCustomerId === null ||
    subscription.dodoCustomerId !== event.customerId
  ) {
    return 'unknown_customer';
  }
  if (
    event.subscriptionId !== null &&
    subscription.dodoSubscriptionId !== null &&
    event.subscriptionId !== subscription.dodoSubscriptionId
  ) {
    return 'unknown_subscription';
  }
  const repeat = await db.billingEvent.findFirst({
    where: { provider: DODO_PROVIDER, providerEventId: delivery.eventId },
    select: { id: true },
  });
  if (repeat) return 'repeat';
  const stored = await db.billingEvent.create({
    data: {
      orgId: actor.orgId,
      provider: DODO_PROVIDER,
      providerEventId: delivery.eventId,
      eventType: event.type,
      occurredAt: event.occurredAt,
      receivedAt: delivery.now,
      dodoCustomerId: event.customerId,
      dodoSubscriptionId: event.subscriptionId,
      ...(event.kind === 'subscription'
        ? {
            dodoStatus: event.status,
            dodoProductId: event.productId,
            dodoQuantity: event.quantity,
            dodoAmountMinor: event.amountMinor,
            dodoCurrency: event.currency,
            dodoNextBillingDate: event.nextBillingDate,
          }
        : { dodoPaymentStatus: event.paymentStatus }),
    },
    select: { id: true },
  });
  await enqueueJob(
    db,
    { orgId: actor.orgId, userId: null, requestId: delivery.requestId },
    BILLING_DODO_EVENT_JOB,
    { billingEventId: stored.id },
    delivery.now,
  );
  return 'accepted';
}
