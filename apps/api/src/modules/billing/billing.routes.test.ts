import { fileURLToPath } from 'node:url';
import { VAT_RATE_FIGURE_CODE } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import { describe, expect, it } from 'vitest';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { billingRoutes } from './billing.routes';
import type { PlanFacts } from './billing.service';

const NOW = new Date('2027-01-10T08:00:00.000Z');
const SUBSCRIPTION = '777777777777777777777777';
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const np = packs.countries.get('np');
const npVat = np?.figures.find((candidate) => candidate.code === VAT_RATE_FIGURE_CODE);

const office: PlanFacts = {
  code: 'np-office-monthly',
  name: 'Office',
  priceMinorUnits: 500_000,
  currency: 'NPR',
  interval: 'month',
  includedSeats: 5,
  includedFilesPerMonth: null,
};

const PLAN_NAMES = new Map([
  [office.code, office.name],
  ['np-growth-monthly', 'Growth'],
]);

const routesWith = (library: PackLibrary = packs) =>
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
  });
const routes = routesWith();

const nprSubscription = {
  id: SUBSCRIPTION,
  planCode: office.code,
  status: 'active',
  effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
  nextBillingDate: new Date('2027-02-01T00:00:00.000Z'),
  pendingPlanCode: null,
  customPriceMinorUnits: null,
  customPriceEndsAt: null,
  trialEndsAt: null,
  pilotEndsAt: null,
};

function withSubscription(subscription: object | null = nprSubscription): Fake {
  const fake = fakeWithMember();
  fake.tenant.subscription?.findFirst?.mockResolvedValue(subscription);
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
]);

describe('GET /billing', () => {
  it('shows the plan in force, usage and VAT, and nothing about another way to pay', async () => {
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
      subscription: { currency: 'NPR' },
    });
    expect(Object.keys(response.json<object>()).sort()).toEqual([
      'plan',
      'subscription',
      'usage',
      'vat',
    ]);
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

  it('shows no plan without a subscription', async () => {
    const response = await call(routes, withSubscription(null), actorAs('owner'), {
      method: 'GET',
      url: '/billing',
    });
    expect(response.json()).toMatchObject({ plan: null, subscription: null });
  });
});

describe('GET /billing VAT', () => {
  const read = (subscription: object | null, library: PackLibrary = packs) =>
    call(routesWith(library), withSubscription(subscription), actorAs('owner'), {
      method: 'GET',
      url: '/billing',
    });

  it('gives the rate and pack version our invoices are priced at', async () => {
    const response = await read(nprSubscription);
    expect(response.json()).toMatchObject({
      vat: {
        rateBasisPoints: npVat?.value?.kind === 'rate' ? npVat.value.basis_points : null,
        packCode: 'np',
        packVersion: np?.manifest.version,
      },
    });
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
