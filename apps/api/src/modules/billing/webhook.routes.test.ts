import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { appWith } from '../../test/fake-app';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import { DODO_ORGANISATION_METADATA_KEY } from './dodo-gateway';
import { signLikeDodo } from './dodo-signature';
import type { DodoSetup } from './dodo-setup';
import { createFakeDodoGateway } from './fake-dodo-gateway';
import { dodoWebhookRoutes } from './webhook.routes';

const KEY = randomBytes(32);
const NOW = new Date('2027-01-10T08:00:00.000Z');
const CUSTOMER = 'cus_synthetic_000';
const DODO_SUBSCRIPTION = 'sub_synthetic_000';
const STORED_EVENT = '666666666666666666666666';

const ON: DodoSetup = {
  mode: 'fake',
  gateway: createFakeDodoGateway(),
  webhookKey: KEY,
  returnUrl: 'http://localhost:5173/settings/billing',
};

/** A synthetic subscription event in Dodo's shape. The customer's name and email are invented. */
function subscriptionEvent(overrides: { customerId?: string; organisationId?: string } = {}) {
  return {
    business_id: 'bus_synthetic_000',
    type: 'subscription.active',
    timestamp: '2027-01-10T07:59:00.000Z',
    data: {
      subscription_id: DODO_SUBSCRIPTION,
      status: 'active',
      product_id: 'pdt_synthetic_000',
      quantity: 2,
      recurring_pre_tax_amount: 9_800,
      currency: 'USD',
      next_billing_date: '2027-02-10T00:00:00.000Z',
      customer: {
        customer_id: overrides.customerId ?? CUSTOMER,
        name: 'Synthetic Consultancy',
        email: 'owner@synthetic.invalid',
        metadata: { [DODO_ORGANISATION_METADATA_KEY]: overrides.organisationId ?? ORG },
      },
    },
  };
}

function setUp(
  options: { setup?: DodoSetup; organisation?: object | null; subscription?: object } = {},
) {
  const fake = flexibleFakeDatabase();
  fake.directory.organisation.findUnique?.mockResolvedValue(
    options.organisation === undefined ? { id: ORG, status: 'active' } : options.organisation,
  );
  fake.tenant.subscription?.findFirst?.mockResolvedValue(
    options.subscription ?? {
      billingRail: 'dodo',
      dodoCustomerId: CUSTOMER,
      dodoSubscriptionId: null,
    },
  );
  fake.tenant.billingEvent?.create?.mockResolvedValue({ id: STORED_EVENT });
  fake.tenant.job?.create?.mockResolvedValue({ id: 'job-1' });
  const routes = dodoWebhookRoutes({ setup: options.setup ?? ON, clock: () => NOW });
  return { fake, app: appWith(routes, null, fake.db) };
}

async function deliver(
  context: ReturnType<typeof setUp>,
  body: unknown,
  signing: { key?: Buffer; at?: Date; id?: string } = {},
) {
  const raw = JSON.stringify(body);
  const headers = signLikeDodo(
    raw,
    signing.key ?? KEY,
    signing.id ?? 'evt_synthetic_000',
    signing.at ?? NOW,
  );
  return (await context.app).inject({
    method: 'POST',
    url: '/api/webhooks/dodo',
    payload: raw,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('POST /api/webhooks/dodo', () => {
  it('stores a signed event for the organisation and queues the job', async () => {
    const context = setUp();
    const response = await deliver(context, subscriptionEvent());
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
    expect(context.fake.tenant.billingEvent?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          provider: 'dodo',
          providerEventId: 'evt_synthetic_000',
          dodoCustomerId: CUSTOMER,
          dodoSubscriptionId: DODO_SUBSCRIPTION,
          dodoStatus: 'active',
        }) as unknown,
      }),
    );
    expect(context.fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'billing.dodo_event',
          resourceId: STORED_EVENT,
        }) as unknown,
      }),
    );
  });

  it('never stores the customer name or email Dodo sends', async () => {
    const context = setUp();
    await deliver(context, subscriptionEvent());
    const stored = JSON.stringify(context.fake.tenant.billingEvent?.create?.mock.calls);
    expect(stored).not.toContain('owner@synthetic.invalid');
    expect(stored).not.toContain('Synthetic Consultancy');
  });

  it('refuses a delivery signed with another secret', async () => {
    const context = setUp();
    const response = await deliver(context, subscriptionEvent(), { key: randomBytes(32) });
    expect(response.statusCode).toBe(401);
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
  });

  it('refuses a delivery signed more than five minutes ago', async () => {
    const context = setUp();
    const response = await deliver(context, subscriptionEvent(), {
      at: new Date(NOW.getTime() - 301_000),
    });
    expect(response.statusCode).toBe(401);
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
  });

  it('ignores a repeat of an event already stored', async () => {
    const context = setUp();
    context.fake.tenant.billingEvent?.findFirst?.mockResolvedValue({ id: STORED_EVENT });
    const response = await deliver(context, subscriptionEvent());
    expect(response.json()).toEqual({ received: true });
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
    expect(context.fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('drops an event naming an organisation we do not know', async () => {
    const context = setUp({ organisation: null });
    const response = await deliver(context, subscriptionEvent());
    expect(response.json()).toEqual({ received: true });
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
  });

  it('drops an event whose customer is not the organisation’s own', async () => {
    const context = setUp();
    const response = await deliver(context, subscriptionEvent({ customerId: 'cus_synthetic_999' }));
    expect(response.json()).toEqual({ received: true });
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
  });

  it('drops an event for an organisation on the NPR rail', async () => {
    const context = setUp({
      subscription: { billingRail: 'npr', dodoCustomerId: CUSTOMER, dodoSubscriptionId: null },
    });
    await deliver(context, subscriptionEvent());
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
  });

  it('drops an event for another Dodo subscription than the one we hold', async () => {
    const context = setUp({
      subscription: {
        billingRail: 'dodo',
        dodoCustomerId: CUSTOMER,
        dodoSubscriptionId: 'sub_synthetic_999',
      },
    });
    await deliver(context, subscriptionEvent());
    expect(context.fake.tenant.billingEvent?.create).not.toHaveBeenCalled();
  });

  it('accepts a suspended organisation’s events: paying is how it comes back', async () => {
    const context = setUp({ organisation: { id: ORG, status: 'suspended' } });
    await deliver(context, subscriptionEvent());
    expect(context.fake.tenant.billingEvent?.create).toHaveBeenCalled();
  });

  it('refuses every delivery while Dodo is off', async () => {
    const context = setUp({ setup: { mode: 'off' } });
    const response = await deliver(context, subscriptionEvent());
    expect(response.statusCode).toBe(401);
  });
});
