import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { DirectoryDb } from '../../platform/db/database';
import { fakeJobRun, JOB_USER } from '../../test/fake-job-context';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { ORG } from '../../test/route-contract';
import type { PlanFacts } from './billing.service';
import { billingDodoCheckoutJob } from './dodo-checkout-job';
import { DodoGatewayError } from './dodo-gateway';
import { createFakeDodoGateway } from './fake-dodo-gateway';

const SUBSCRIPTION = '777777777777777777777777';
const NOW = new Date('2027-01-10T08:00:00.000Z');
const RETURN_URL = 'http://localhost:5173/settings/billing';

const plan: PlanFacts = {
  code: 'intl-office-monthly',
  name: 'Office',
  priceMinorUnits: 4_900,
  currency: 'USD',
  interval: 'month',
  includedSeats: 5,
  includedFilesPerMonth: null,
  dodoProductId: 'pdt_synthetic_000',
};

const subscription = {
  id: SUBSCRIPTION,
  billingRail: 'dodo',
  planCode: plan.code,
  pendingPlanCode: null,
  nextBillingDate: new Date('2027-02-01T00:00:00.000Z'),
  dodoCustomerId: null,
};

function setUp(
  options: { subscription?: object; plan?: PlanFacts | null; branches?: number } = {},
) {
  const fake = flexibleFakeDatabase();
  fake.tenant.subscription?.findUnique?.mockResolvedValue(options.subscription ?? subscription);
  fake.tenant.branch?.count?.mockResolvedValue(options.branches ?? 2);
  fake.directory.organisation.findUnique?.mockResolvedValue({ name: 'Synthetic Consultancy' });
  fake.directory.user.findUnique?.mockResolvedValue({ email: 'owner@synthetic.invalid' });
  const gateway = createFakeDodoGateway();
  const job = billingDodoCheckoutJob({
    setup: { mode: 'fake', gateway, webhookKey: randomBytes(32), returnUrl: RETURN_URL },
    findPlan: () => Promise.resolve(options.plan === undefined ? plan : options.plan),
    directory: fake.directory as unknown as DirectoryDb,
  });
  const run = fakeJobRun(job, fake, { payload: { subscriptionId: SUBSCRIPTION }, now: NOW });
  return { fake, gateway, ...run };
}

const subscriptionUpdates = (fake: ReturnType<typeof flexibleFakeDatabase>) =>
  (fake.tenant.subscription?.update?.mock.calls ?? []).map(
    (call: unknown[]) => (call[0] as { data: object }).data,
  );

describe('billing.dodo_checkout', () => {
  it('creates the customer with our organisation ID, then a checkout per open branch', async () => {
    const { fake, gateway, run, completeIn } = setUp();
    await run();
    expect(gateway.customers).toEqual([
      { customerId: expect.any(String) as unknown, organisationId: ORG },
    ]);
    expect(gateway.checkouts).toEqual([
      expect.objectContaining({ productId: 'pdt_synthetic_000', quantity: 2 }),
    ]);
    const [customerWrite, checkoutWrite] = subscriptionUpdates(fake);
    expect(customerWrite).toEqual({ dodoCustomerId: gateway.customers[0]?.customerId });
    expect(checkoutWrite).toEqual({
      dodoCheckoutUrl: expect.stringContaining(`${RETURN_URL}?fake_checkout=`) as unknown,
      dodoCheckoutCreatedAt: NOW,
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['billing.checkout_ready']);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('reads the email of the owner who asked', async () => {
    const { fake, run } = setUp();
    await run();
    expect(fake.directory.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: JOB_USER } }),
    );
  });

  it('reuses a customer already created', async () => {
    const { gateway, run } = setUp({
      subscription: { ...subscription, dodoCustomerId: 'cus_synthetic_000' },
    });
    await run();
    expect(gateway.customers).toEqual([]);
    expect(gateway.checkouts[0]?.customerId).toBe('cus_synthetic_000');
  });

  it('retries when Dodo is unreachable, writing nothing', async () => {
    const { fake, gateway, run } = setUp({
      subscription: { ...subscription, dodoCustomerId: 'cus_synthetic_000' },
    });
    gateway.failNext('dodo_unreachable');
    await expect(run()).rejects.toMatchObject({ code: 'dodo_unreachable', retry: true });
    expect(subscriptionUpdates(fake)).toEqual([]);
  });

  it('keeps a new customer when the checkout then fails, so a retry makes no second one', async () => {
    const { fake, gateway, run } = setUp();
    gateway.createCheckout = () => Promise.reject(new DodoGatewayError('dodo_unreachable'));
    await expect(run()).rejects.toMatchObject({ code: 'dodo_unreachable' });
    expect(subscriptionUpdates(fake)).toEqual([
      { dodoCustomerId: gateway.customers[0]?.customerId },
    ]);
  });

  it('reports a refusal from Dodo without retrying', async () => {
    const { gateway, run } = setUp();
    gateway.failNext('dodo_refused');
    await expect(run()).rejects.toMatchObject({ code: 'dodo_refused', retry: false, report: true });
  });

  it('refuses a plan with no Dodo product, for a person to fix', async () => {
    const { gateway, run } = setUp({ plan: { ...plan, dodoProductId: null } });
    await expect(run()).rejects.toMatchObject({ code: 'plan_not_on_dodo', report: true });
    expect(gateway.customers).toEqual([]);
  });

  it('refuses an organisation with no open branch', async () => {
    const { run } = setUp({ branches: 0 });
    await expect(run()).rejects.toMatchObject({ code: 'no_open_branch', retry: false });
  });

  it('refuses an organisation moved to the NPR rail since the request', async () => {
    const { run } = setUp({ subscription: { ...subscription, billingRail: 'npr' } });
    await expect(run()).rejects.toMatchObject({ code: 'not_dodo_rail' });
  });
});
