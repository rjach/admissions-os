import { randomBytes } from 'node:crypto';
import { VAT_RATE_FIGURE_CODE } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import { describe, expect, it } from 'vitest';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { appWith, FROM_WEB_APP } from '../../test/fake-app';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  RECORD,
  supportInOrg,
  type Fake,
} from '../../test/route-contract';
import { billingRoutes } from './billing.routes';
import type { PlanFacts } from './billing.service';
import { createDodoSetup, type DodoSetup } from './dodo-setup';

const NOW = new Date('2027-01-10T08:00:00.000Z');
const SUBSCRIPTION = '777777777777777777777777';
const HOUR_MS = 60 * 60 * 1000;
const PACKS_DIRECTORY = new URL('../../../../../packs', import.meta.url).pathname;
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const np = packs.countries.get('np');
const npVat = np?.figures.find((candidate) => candidate.code === VAT_RATE_FIGURE_CODE);

const FAKE_DODO = createDodoSetup(
  { DODO_MODE: 'fake', DODO_WEBHOOK_SECRET: randomBytes(32), WEB_ORIGIN: 'http://localhost:5173' },
  fetch,
);

const office: PlanFacts = {
  code: 'np-office-monthly',
  name: 'Office',
  priceMinorUnits: 500_000,
  currency: 'NPR',
  interval: 'month',
  includedSeats: 5,
  includedFilesPerMonth: null,
  dodoProductId: null,
};

const PLAN_NAMES = new Map([
  [office.code, office.name],
  ['np-growth-monthly', 'Growth'],
]);

const routesWith = (dodo: DodoSetup = FAKE_DODO, library: PackLibrary = packs) =>
  billingRoutes({
    clock: () => NOW,
    packs: library,
    plans: {
      findPlan: (code) => Promise.resolve(code === office.code ? office : null),
      planNames: (codes) =>
        Promise.resolve(
          new Map(
            codes.flatMap((code) => {
              const name = PLAN_NAMES.get(code);
              return name ? [[code, name] as const] : [];
            }),
          ),
        ),
    },
    dodo,
  });
const routes = routesWith();

const nprSubscription = {
  id: SUBSCRIPTION,
  planCode: office.code,
  status: 'active',
  billingRail: 'npr',
  effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
  nextBillingDate: new Date('2027-02-01T00:00:00.000Z'),
  pendingPlanCode: null,
  customPriceMinorUnits: null,
  customPriceEndsAt: null,
  trialEndsAt: null,
  pilotEndsAt: null,
  dodoStatus: null,
  dodoNextBillingDate: null,
  dodoLastPaymentStatus: null,
  dodoCheckoutUrl: null,
  dodoCheckoutCreatedAt: null,
};
const dodoSubscription = { ...nprSubscription, billingRail: 'dodo' };

function withSubscription(subscription: object | null = dodoSubscription): Fake {
  const fake = fakeWithMember();
  fake.tenant.subscription?.findFirst?.mockResolvedValue(subscription);
  fake.tenant.job?.create?.mockResolvedValue({ id: 'job-1' });
  return fake;
}

describeRouteContracts(routes, [
  { name: 'GET /billing', method: 'GET', url: '/billing', action: 'billing.read' },
  {
    name: 'GET /billing/plan-changes',
    method: 'GET',
    url: '/billing/plan-changes',
    action: 'billing.read',
    invalid: { url: '/billing/plan-changes?cursor=SYNTH-ECHO-CURSOR', echo: 'SYNTH-ECHO-CURSOR' },
  },
  {
    name: 'GET /billing/invoices',
    method: 'GET',
    url: '/billing/invoices',
    action: 'billing.read',
    invalid: { url: '/billing/invoices?limit=SYNTH-ECHO-LIMIT', echo: 'SYNTH-ECHO-LIMIT' },
  },
  {
    name: 'GET /billing/invoices/:invoiceId',
    method: 'GET',
    url: `/billing/invoices/${RECORD}`,
    action: 'billing.read',
    invalid: { url: '/billing/invoices/SYNTH-ECHO-ID', echo: 'SYNTH-ECHO-ID' },
    readsRecord: true,
  },
  {
    name: 'GET /billing/checkout',
    method: 'GET',
    url: '/billing/checkout',
    action: 'billing.checkout',
    readsRecord: true,
  },
  {
    name: 'POST /billing/checkout',
    method: 'POST',
    url: '/billing/checkout',
    action: 'billing.checkout',
    readsRecord: true,
  },
]);

describe('GET /billing', () => {
  it('shows the plan in force, usage, and no Dodo block on the NPR rail', async () => {
    const fake = withSubscription(nprSubscription);
    fake.tenant.membership?.count?.mockResolvedValue(3);
    fake.tenant.branch?.count?.mockResolvedValue(2);
    const response = await call(routes, fake, actorAs('finance'), {
      method: 'GET',
      url: '/billing',
    });
    expect(response.json()).toMatchObject({
      plan: { code: office.code, priceMinorUnits: 500_000, includedSeats: 5 },
      usage: { activeMembers: 3, openBranches: 2 },
      billingRail: 'npr',
      dodo: null,
    });
    expect(response.body).not.toContain('dodoProductId');
  });

  it('names the plan and the coming plan beside their codes', async () => {
    const fake = withSubscription({ ...nprSubscription, pendingPlanCode: 'np-growth-monthly' });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/billing',
    });
    expect(response.json()).toMatchObject({
      subscription: {
        planCode: office.code,
        planName: 'Office',
        pendingPlanCode: 'np-growth-monthly',
        pendingPlanName: 'Growth',
      },
    });
  });

  it('leaves a name null when the plan record is missing, keeping the code', async () => {
    const fake = withSubscription({ ...nprSubscription, pendingPlanCode: 'np-retired-monthly' });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/billing',
    });
    expect(response.json()).toMatchObject({
      subscription: { pendingPlanCode: 'np-retired-monthly', pendingPlanName: null },
    });
  });

  it.each([
    { rail: 'dodo', dodo: FAKE_DODO, available: true },
    { rail: 'dodo', dodo: { mode: 'off' } as const, available: false },
    { rail: 'npr', dodo: FAKE_DODO, available: false },
  ])(
    'says card payment is available $available on the $rail rail with Dodo $dodo.mode',
    async ({ rail, dodo, available }) => {
      const fake = withSubscription({ ...nprSubscription, billingRail: rail });
      const response = await call(routesWith(dodo), fake, actorAs('finance'), {
        method: 'GET',
        url: '/billing',
      });
      expect(response.json()).toMatchObject({ cardPaymentAvailable: available });
    },
  );

  it('says card payment is not available without a subscription', async () => {
    const response = await call(routes, withSubscription(null), actorAs('owner'), {
      method: 'GET',
      url: '/billing',
    });
    expect(response.json()).toMatchObject({ plan: null, cardPaymentAvailable: false });
  });
});

describe('GET /billing VAT', () => {
  const read = (subscription: object | null, library: PackLibrary = packs) =>
    call(routesWith(FAKE_DODO, library), withSubscription(subscription), actorAs('owner'), {
      method: 'GET',
      url: '/billing',
    });

  it('gives the NPR rail the rate and pack version our invoices are priced at', async () => {
    const response = await read(nprSubscription);
    expect(response.json()).toMatchObject({
      vat: {
        rateBasisPoints: npVat?.value?.kind === 'rate' ? npVat.value.basis_points : null,
        packCode: 'np',
        packVersion: np?.manifest.version,
      },
    });
  });

  it('gives no VAT on the Dodo rail, which adds its own tax', async () => {
    const response = await read(dodoSubscription);
    expect(response.json()).toMatchObject({ vat: null });
  });

  it('gives no VAT without a subscription', async () => {
    const response = await read(null);
    expect(response.json()).toMatchObject({ vat: null });
  });

  it('says the rate is null when the pack has no settled rate, without refusing the page', async () => {
    if (!np) throw new Error('the np pack is loaded');
    const withoutRate: PackLibrary = {
      ...packs,
      countries: new Map([
        ...packs.countries,
        [
          'np',
          {
            ...np,
            figures: np.figures.filter((candidate) => candidate.code !== VAT_RATE_FIGURE_CODE),
          },
        ],
      ]),
    };
    const response = await read(nprSubscription, withoutRate);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ vat: { rateBasisPoints: null, packCode: 'np' } });
  });
});

describe('GET /billing/plan-changes', () => {
  it('shows every change as made by Admissions OS support, never the staff member or reason', async () => {
    const fake = fakeWithMember();
    fake.tenant.planChange?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        kind: 'plan',
        fromPlanCode: 'np-office-monthly',
        toPlanCode: 'np-growth-monthly',
        effect: 'now',
        effectiveFrom: NOW,
        customPriceMinorUnits: null,
        customPriceEndsAt: null,
        pilotEndsAt: null,
        at: NOW,
        staffId: 'dddddddddddddddddddddddd',
        reason: 'Synthetic internal reason',
      },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/billing/plan-changes',
    });
    expect(response.json()).toMatchObject({
      items: [{ id: RECORD, changedBy: 'admissions_os_support' }],
    });
    expect(response.body).not.toContain('Synthetic internal reason');
    expect(response.body).not.toContain('dddddddddddddddddddddddd');
  });

  it('names the plans beside their codes', async () => {
    const fake = fakeWithMember();
    fake.tenant.planChange?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        kind: 'plan',
        fromPlanCode: null,
        toPlanCode: 'np-office-monthly',
        effect: 'now',
        effectiveFrom: NOW,
        customPriceMinorUnits: null,
        customPriceEndsAt: null,
        pilotEndsAt: null,
        at: NOW,
      },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/billing/plan-changes',
    });
    expect(response.json()).toMatchObject({
      items: [
        {
          fromPlanCode: null,
          fromPlanName: null,
          toPlanCode: 'np-office-monthly',
          toPlanName: 'Office',
        },
      ],
    });
  });
});

describe('GET /billing/invoices', () => {
  it('lists only issued invoices', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('owner'), { method: 'GET', url: '/billing/invoices' });
    expect(fake.tenant.platformInvoice?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'issued' } }),
    );
  });

  it('reads one invoice only when it is issued, so drafts are not found', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/billing/invoices/${RECORD}`,
    });
    expect(fake.tenant.platformInvoice?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: RECORD, status: 'issued' } }),
    );
  });
});

describe('POST /billing/checkout', () => {
  const request = { method: 'POST' as const, url: '/billing/checkout' };

  it('queues the checkout job and audits the request', async () => {
    const fake = withSubscription();
    const response = await call(routes, fake, actorAs('owner'), request);
    expect(response.json()).toEqual({
      state: 'pending',
      checkoutUrl: null,
      subscriptionId: SUBSCRIPTION,
    });
    expect(fake.tenant.job?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'billing.dodo_checkout',
          resourceId: SUBSCRIPTION,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['billing.checkout_request']);
  });

  it('does not queue a second job while one is running', async () => {
    const fake = withSubscription();
    fake.tenant.job?.findFirst?.mockResolvedValue({ id: 'job-0', status: 'running' });
    const response = await call(routes, fake, actorAs('owner'), request);
    expect(response.json()).toMatchObject({ state: 'pending' });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('is open to a suspended organisation: paying is how it comes back', async () => {
    const fake = withSubscription();
    const app = await appWith(routes, actorAs('owner'), fake.db, 'suspended');
    const response = await app.inject({
      method: 'POST',
      url: '/api/billing/checkout',
      headers: FROM_WEB_APP,
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses support, which is read only', async () => {
    const fake = withSubscription();
    const response = await call(routes, fake, supportInOrg(), request);
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
  });

  it('refuses an organisation on the NPR rail', async () => {
    const fake = withSubscription(nprSubscription);
    const response = await call(routes, fake, actorAs('owner'), request);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.job?.create).not.toHaveBeenCalled();
  });

  it('answers unavailable while Dodo is off', async () => {
    const fake = withSubscription();
    const response = await call(routesWith({ mode: 'off' }), fake, actorAs('owner'), request);
    expect(response.json()).toMatchObject({ error: { code: 'unavailable' } });
  });

  it('refuses finance, which may read billing but not pay', async () => {
    const fake = withSubscription();
    const response = await call(routes, fake, actorAs('finance'), request);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('GET /billing/checkout', () => {
  const request = { method: 'GET' as const, url: '/billing/checkout' };
  const ready = (createdAt: Date) =>
    withSubscription({
      ...dodoSubscription,
      dodoCheckoutUrl: 'https://test.checkout.dodopayments.com/session/cks_synthetic',
      dodoCheckoutCreatedAt: createdAt,
    });

  it('gives the link once the job has it', async () => {
    const fake = ready(new Date(NOW.getTime() - HOUR_MS));
    fake.tenant.job?.findFirst?.mockResolvedValue({ id: 'job-1', status: 'succeeded' });
    const response = await call(routes, fake, actorAs('owner'), request);
    expect(response.json()).toEqual({
      state: 'ready',
      checkoutUrl: 'https://test.checkout.dodopayments.com/session/cks_synthetic',
    });
  });

  it('withholds a link 23 hours old, before Dodo expires it', async () => {
    const fake = ready(new Date(NOW.getTime() - 23 * HOUR_MS));
    fake.tenant.job?.findFirst?.mockResolvedValue({ id: 'job-1', status: 'succeeded' });
    const response = await call(routes, fake, actorAs('owner'), request);
    expect(response.json()).toEqual({ state: 'none', checkoutUrl: null });
  });

  it('says failed when the job failed', async () => {
    const fake = withSubscription();
    fake.tenant.job?.findFirst?.mockResolvedValue({ id: 'job-1', status: 'failed' });
    const response = await call(routes, fake, actorAs('owner'), request);
    expect(response.json()).toEqual({ state: 'failed', checkoutUrl: null });
  });

  it('says none before anything was asked', async () => {
    const response = await call(routes, withSubscription(), actorAs('owner'), request);
    expect(response.json()).toEqual({ state: 'none', checkoutUrl: null });
  });

  it('is not shown to support', async () => {
    const response = await call(routes, withSubscription(), supportInOrg(), request);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});
