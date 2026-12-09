import { describe, expect, it } from 'vitest';
import { fakeJobRun } from '../../test/fake-job-context';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { billingDodoEventJob } from './dodo-event-job';

const EVENT = '666666666666666666666666';
const SUBSCRIPTION = '777777777777777777777777';
const NOW = new Date('2027-01-10T08:00:00.000Z');
const CUSTOMER = 'cus_synthetic_000';
const EARLIER = new Date('2027-01-10T07:00:00.000Z');
const LATER = new Date('2027-01-10T07:30:00.000Z');

const subscriptionEvent = {
  id: EVENT,
  eventType: 'subscription.active',
  occurredAt: LATER,
  processedAt: null,
  dodoCustomerId: CUSTOMER,
  dodoSubscriptionId: 'sub_synthetic_000',
  dodoStatus: 'active',
  dodoProductId: 'pdt_synthetic_000',
  dodoQuantity: 2,
  dodoAmountMinor: 9_800,
  dodoCurrency: 'USD',
  dodoNextBillingDate: new Date('2027-02-10T00:00:00.000Z'),
  dodoPaymentStatus: null,
};

const mirror = {
  id: SUBSCRIPTION,
  billingRail: 'dodo',
  dodoCustomerId: CUSTOMER,
  dodoSubscriptionId: null,
  dodoEventAt: null,
  dodoLastPaymentAt: null,
};

function run(event: object | null, subscription: object | null = mirror) {
  const fake = flexibleFakeDatabase();
  fake.tenant.billingEvent?.findUnique?.mockResolvedValue(event);
  fake.tenant.subscription?.findFirst?.mockResolvedValue(subscription);
  const job = fakeJobRun(billingDodoEventJob(), fake, {
    payload: { billingEventId: EVENT },
    now: NOW,
  });
  return { fake, ...job };
}

const updateData = (fake: ReturnType<typeof flexibleFakeDatabase>, model: string) =>
  (fake.tenant[model]?.update?.mock.calls[0]?.[0] as { data: object } | undefined)?.data;

describe('billing.dodo_event', () => {
  it('copies a subscription event to the mirror and marks it applied', async () => {
    const { fake, run: start, completeIn } = run(subscriptionEvent);
    await start();
    expect(updateData(fake, 'subscription')).toEqual({
      dodoSubscriptionId: 'sub_synthetic_000',
      dodoStatus: 'active',
      dodoProductId: 'pdt_synthetic_000',
      dodoQuantity: 2,
      dodoAmountMinor: 9_800,
      dodoCurrency: 'USD',
      dodoNextBillingDate: new Date('2027-02-10T00:00:00.000Z'),
      dodoEventAt: LATER,
    });
    expect(updateData(fake, 'billingEvent')).toEqual({ processedAt: NOW, outcome: 'applied' });
    expect(auditActionsOf(fake.tenant)).toEqual(['billing.dodo_event_applied']);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('never changes the plan or status our entitlements come from', async () => {
    const { fake, run: start } = run(subscriptionEvent);
    await start();
    const data = updateData(fake, 'subscription') ?? {};
    for (const field of ['planCode', 'status', 'pendingPlanCode', 'billingRail']) {
      expect(data).not.toHaveProperty(field);
    }
  });

  it('ignores an event older than the last one applied', async () => {
    const { fake, run: start } = run(subscriptionEvent, { ...mirror, dodoEventAt: new Date(NOW) });
    await start();
    expect(fake.tenant.subscription?.update).not.toHaveBeenCalled();
    expect(updateData(fake, 'billingEvent')).toEqual({ processedAt: NOW, outcome: 'ignored' });
    expect(auditActionsOf(fake.tenant)).toEqual(['billing.dodo_event_ignored']);
  });

  it('records a payment event as the last payment only', async () => {
    const payment = {
      ...subscriptionEvent,
      eventType: 'payment.failed',
      dodoStatus: null,
      dodoProductId: null,
      dodoQuantity: null,
      dodoAmountMinor: null,
      dodoCurrency: null,
      dodoNextBillingDate: null,
      dodoPaymentStatus: 'failed',
    };
    const { fake, run: start } = run(payment, { ...mirror, dodoLastPaymentAt: EARLIER });
    await start();
    expect(updateData(fake, 'subscription')).toEqual({
      dodoLastPaymentStatus: 'failed',
      dodoLastPaymentAt: LATER,
    });
  });

  it('ignores an event whose customer no longer matches', async () => {
    const { fake, run: start } = run(subscriptionEvent, {
      ...mirror,
      dodoCustomerId: 'cus_synthetic_999',
    });
    await start();
    expect(fake.tenant.subscription?.update).not.toHaveBeenCalled();
  });

  it('leaves an event already processed alone', async () => {
    const { fake, run: start, completeIn } = run({ ...subscriptionEvent, processedAt: EARLIER });
    await start();
    expect(fake.tenant.subscription?.update).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('fails without retry when the event is missing', async () => {
    const { run: start } = run(null);
    await expect(start()).rejects.toMatchObject({ code: 'event_missing', retry: false });
  });
});
