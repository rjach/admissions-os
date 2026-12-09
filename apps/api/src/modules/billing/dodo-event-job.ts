import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { handleJob, JobError, type RegisteredJob } from '../../platform/jobs';
import { BILLING_DODO_EVENT_JOB } from './billing-job-kinds';

/**
 * `billing.dodo_event`: applies one stored Dodo event to the organisation's
 * subscription mirror, in one transaction with the job's end. The mirror is
 * what Dodo says; entitlements stay on our own subscription fields, which no
 * Dodo event changes (docs/12, "Manual plan changes"). Events can arrive out
 * of order, so an event older than the last one applied is ignored. Safe to
 * run twice: a processed event is left alone.
 */

const EVENT_FIELDS = {
  id: true,
  eventType: true,
  occurredAt: true,
  processedAt: true,
  dodoCustomerId: true,
  dodoSubscriptionId: true,
  dodoStatus: true,
  dodoProductId: true,
  dodoQuantity: true,
  dodoAmountMinor: true,
  dodoCurrency: true,
  dodoNextBillingDate: true,
  dodoPaymentStatus: true,
} as const;

type StoredEvent = NonNullable<Awaited<ReturnType<typeof loadEvent>>>;

function loadEvent(transaction: TenantTransaction, billingEventId: string) {
  return transaction.billingEvent.findUnique({
    where: { id: billingEventId },
    select: EVENT_FIELDS,
  });
}

interface MirrorState {
  id: string;
  billingRail: 'npr' | 'dodo';
  dodoCustomerId: string | null;
  dodoSubscriptionId: string | null;
  dodoEventAt: Date | null;
  dodoLastPaymentAt: Date | null;
}

const isOlder = (event: Date, applied: Date | null): boolean =>
  applied !== null && event.getTime() < applied.getTime();

/** Whether the event still belongs to this organisation's Dodo customer and subscription. */
function belongsTo(event: StoredEvent, subscription: MirrorState): boolean {
  if (subscription.billingRail !== 'dodo') return false;
  if (subscription.dodoCustomerId !== event.dodoCustomerId) return false;
  return (
    event.dodoSubscriptionId === null ||
    subscription.dodoSubscriptionId === null ||
    subscription.dodoSubscriptionId === event.dodoSubscriptionId
  );
}

/**
 * The mirror change an event makes, or null when it changes nothing (stale,
 * or not this organisation's).
 */
function mirrorChange(event: StoredEvent, subscription: MirrorState) {
  if (!belongsTo(event, subscription)) return null;
  if (event.dodoPaymentStatus !== null) {
    if (isOlder(event.occurredAt, subscription.dodoLastPaymentAt)) return null;
    return { dodoLastPaymentStatus: event.dodoPaymentStatus, dodoLastPaymentAt: event.occurredAt };
  }
  if (isOlder(event.occurredAt, subscription.dodoEventAt)) return null;
  return {
    dodoSubscriptionId: event.dodoSubscriptionId,
    dodoStatus: event.dodoStatus,
    dodoProductId: event.dodoProductId,
    dodoQuantity: event.dodoQuantity,
    dodoAmountMinor: event.dodoAmountMinor,
    dodoCurrency: event.dodoCurrency,
    dodoNextBillingDate: event.dodoNextBillingDate,
    dodoEventAt: event.occurredAt,
  };
}

/** @returns The job, for server.ts's job list */
export function billingDodoEventJob(): RegisteredJob {
  return handleJob(BILLING_DODO_EVENT_JOB, async (context) => {
    const { db, job, payload } = context;
    const now = context.now();
    const outcome = await db.$transaction(async (transaction) => {
      const event = await loadEvent(transaction, payload.billingEventId);
      if (!event) throw new JobError('event_missing', false);
      if (event.processedAt !== null) {
        await context.completeIn(transaction);
        return null;
      }
      const subscription = await transaction.subscription.findFirst({
        select: {
          id: true,
          billingRail: true,
          dodoCustomerId: true,
          dodoSubscriptionId: true,
          dodoEventAt: true,
          dodoLastPaymentAt: true,
        },
      });
      if (!subscription) throw new JobError('subscription_missing', false, { report: true });
      const change = mirrorChange(event, subscription);
      if (change) {
        await transaction.subscription.update({
          where: { id: subscription.id },
          data: change,
          select: { id: true },
        });
      }
      const applied = change ? 'applied' : 'ignored';
      await transaction.billingEvent.update({
        where: { id: event.id },
        data: { processedAt: now, outcome: applied },
        select: { id: true },
      });
      await recordAudit(transaction, systemAuditActor(job.orgId, null), context.requestId, {
        action: applied === 'applied' ? 'billing.dodo_event_applied' : 'billing.dodo_event_ignored',
        resourceType: 'billing_event',
        resourceId: event.id,
      });
      await context.completeIn(transaction);
      return applied;
    });
    if (outcome) {
      context.logger.info(
        { jobId: job.id, orgId: job.orgId, billingEventId: payload.billingEventId, outcome },
        'dodo event processed',
      );
    }
  });
}
