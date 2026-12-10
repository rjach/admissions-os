import { randomBytes } from 'node:crypto';
import { nextFiscalYearLabel, platformBranchPriceMinor, pricePlatformLines } from '@aos/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  createJobRegistry,
  createJobRunner,
  DEFAULT_JOB_RUNNER_OPTIONS,
  systemActor,
} from '../../platform/jobs';
import { createLogger } from '../../platform/logger';
import {
  adminPost,
  buildAdminApp,
  signedInAdmin,
  tenantBody,
  type AdminSignedIn,
} from '../../test/admin-harness';
import { acceptAndEnrol, get, TestClock } from '../../test/auth-harness';
import type { BillingSetup } from '../../routes';
import { billingJobs } from './billing-jobs';
import { DODO_ORGANISATION_METADATA_KEY } from './dodo-gateway';
import { signLikeDodo } from './dodo-signature';
import { createFakeDodoGateway } from './fake-dodo-gateway';
import { createPlanLookup } from './plan-lookup';

/**
 * Our billing on a real MongoDB: a fiscal year, invoices issued with numbers
 * in order, payments and credit notes, what each organisation sees of it, and
 * a signed Dodo event reaching the subscription mirror once.
 */

const WEBHOOK_KEY = randomBytes(32);
const SELLER = {
  name: 'Synthetic Seller, not a real invoice',
  panNumber: '000000000',
  address: 'Synthetic address, not for use',
};
const BANK = {
  bankName: 'Synthetic Bank',
  accountName: 'Synthetic Seller',
  accountNumber: 'SYNTH-ACCOUNT-000',
  branch: 'Synthetic branch',
};
/** Used only when no earlier run started a fiscal year. Far in the future, so it never meets a real one. */
const FIRST_TEST_FISCAL_YEAR = '2200/01';

/**
 * The year after the latest one started. Labels are global, the test database is never
 * reset, and only the next year may start.
 */
async function nextTestFiscalYear(app: FastifyInstance, cookie: string): Promise<string> {
  const response = await get(app, '/admin/fiscal-years', cookie);
  expect(response.statusCode, response.body).toBe(200);
  const { items } = response.json<{ items: { fiscalYearLabel: string }[] }>();
  const latest = items[0]?.fiscalYearLabel;
  return (latest ? nextFiscalYearLabel(latest) : null) ?? FIRST_TEST_FISCAL_YEAR;
}

let db: Database;
let app: FastifyInstance;
let clock: TestClock;
let owner: AdminSignedIn;
let finance: AdminSignedIn;
let billing: BillingSetup;
let fiscalYear: string;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  clock = new TestClock();
  billing = {
    dodo: {
      mode: 'fake',
      gateway: createFakeDodoGateway(),
      webhookKey: WEBHOOK_KEY,
      returnUrl: 'http://localhost:5173/settings/billing',
    },
    invoicing: { approved: true, seller: SELLER, bank: BANK, paymentDays: 15 },
  };
  app = await buildAdminApp(db, clock, { billing });
  owner = await signedInAdmin(app, db, clock, ['platform_owner']);
  finance = await signedInAdmin(app, db, clock, ['finance']);
  fiscalYear = await nextTestFiscalYear(app, finance.cookie);
  const started = await adminPost(
    app,
    '/admin/fiscal-years',
    { label: fiscalYear, reason: 'Synthetic fiscal year for tests' },
    finance.cookie,
  );
  expect(started.statusCode, started.body).toBe(200);
});

describe('fiscal years', () => {
  it('refuses a year that skips one after the latest', async () => {
    const afterNext = nextFiscalYearLabel(nextFiscalYearLabel(fiscalYear) ?? '');
    const skipped = await adminPost(
      app,
      '/admin/fiscal-years',
      { label: afterNext, reason: 'Skips a fiscal year' },
      finance.cookie,
    );
    expect(skipped.statusCode).toBe(409);
    expect(skipped.json()).toMatchObject({
      error: {
        code: 'conflict',
        message: `Only ${nextFiscalYearLabel(fiscalYear) ?? ''} can be started: it is the year after ${fiscalYear}, the latest one started.`,
        issues: [{ path: 'fiscal_year', message: 'not_next_fiscal_year' }],
      },
    });
  });
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

async function createTenant(label: string, overrides: Record<string, unknown> = {}) {
  const created = await adminPost(
    app,
    '/admin/tenants',
    tenantBody(label, overrides),
    owner.cookie,
  );
  expect(created.statusCode, created.body).toBe(200);
  const { organisationId, inviteUrl } = created.json<{
    organisationId: string;
    inviteUrl: string;
  }>();
  const signedIn = await acceptAndEnrol(app, clock, inviteUrl);
  return { organisationId, cookie: signedIn.cookie };
}

async function draftAndIssue(organisationId: string): Promise<{ invoiceId: string }> {
  const drafted = await adminPost(
    app,
    `/admin/tenants/${organisationId}/platform-invoices`,
    {
      periodStart: '2027-01-01',
      periodEnd: '2027-01-31',
      planLine: true,
      lines: [],
      reason: 'Monthly invoice',
    },
    finance.cookie,
  );
  expect(drafted.statusCode, drafted.body).toBe(200);
  const { invoiceId } = drafted.json<{ invoiceId: string }>();
  const issued = await adminPost(
    app,
    `/admin/platform-invoices/${invoiceId}/issue`,
    { reason: 'Checked the lines' },
    finance.cookie,
  );
  expect(issued.statusCode, issued.body).toBe(200);
  return { invoiceId };
}

async function adminInvoice(invoiceId: string) {
  const response = await get(app, `/admin/platform-invoices/${invoiceId}`, finance.cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{
    number: string;
    totalMinor: number;
    paymentStatus: string;
    status: string;
  }>();
}

const sequenceOf = (number: string): number => Number(number.slice(-6));

describe('our NPR invoices', () => {
  let tenantA: { organisationId: string; cookie: string };
  let tenantB: { organisationId: string; cookie: string };
  let invoiceId: string;

  beforeAll(async () => {
    tenantA = await createTenant('billing-a');
    tenantB = await createTenant('billing-b');
    ({ invoiceId } = await draftAndIssue(tenantA.organisationId));
  });

  it('numbers the invoice in the current fiscal year with VAT from the pack', async () => {
    const invoice = await adminInvoice(invoiceId);
    expect(invoice.status).toBe('issued');
    expect(invoice.number).toMatch(new RegExp(`^AOS-${fiscalYear.replace('/', '\\/')}-\\d{6}$`));
    expect(invoice).toMatchObject({ paymentStatus: 'unpaid' });
  });

  it('shows the issued invoice to its organisation, with our details and theirs', async () => {
    const list = await get(app, '/billing/invoices', tenantA.cookie);
    expect(list.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toContain(
      invoiceId,
    );
    const detail = await get(app, `/billing/invoices/${invoiceId}`, tenantA.cookie);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json()).toMatchObject({
      seller: SELLER,
      buyer: { name: 'Synthetic billing-a' },
      sellerBank: BANK,
      dueOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown,
    });
  });

  it('warns finance on a draft for an organisation with no VAT number', async () => {
    const drafted = await adminPost(
      app,
      `/admin/tenants/${tenantB.organisationId}/platform-invoices`,
      {
        periodStart: '2027-01-01',
        periodEnd: '2027-01-31',
        planLine: true,
        lines: [],
        reason: 'Monthly invoice',
      },
      finance.cookie,
    );
    const draftId = drafted.json<{ invoiceId: string }>().invoiceId;
    const draft = await get(app, `/admin/platform-invoices/${draftId}`, finance.cookie);
    expect(draft.json()).toMatchObject({
      status: 'draft',
      sellerBank: null,
      dueOn: null,
      issueWarnings: ['buyer_vat_number_missing'],
    });
  });

  it('keeps it from another organisation, which gets not_found', async () => {
    const list = await get(app, '/billing/invoices', tenantB.cookie);
    expect(list.json<{ items: unknown[] }>().items).toEqual([]);
    const detail = await get(app, `/billing/invoices/${invoiceId}`, tenantB.cookie);
    expect(detail.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('copies the issue to the organisation’s own audit log, as support', async () => {
    const events = await runWithContext(
      { requestId: 'test', actor: systemActor(tenantA.organisationId) },
      () =>
        db.tenant.auditEvent.findMany({
          where: { action: 'platform_invoice.issue', resourceId: invoiceId },
          select: { actorKind: true },
        }),
    );
    expect(events).toEqual([{ actorKind: 'platform_support' }]);
  });

  it('lists the new invoice as unpaid, not paid, by payment state for the tenant', async () => {
    const ids = async (paymentStatus: string) => {
      const response = await get(
        app,
        `/admin/platform-invoices?organisationId=${tenantA.organisationId}&paymentStatus=${paymentStatus}`,
        finance.cookie,
      );
      expect(response.statusCode, response.body).toBe(200);
      return response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    };
    expect(await ids('unpaid')).toContain(invoiceId);
    expect(await ids('paid')).not.toContain(invoiceId);
  });

  it('gives finance the VAT rate the invoice was priced at', async () => {
    const vat = (await get(app, '/admin/platform-vat', finance.cookie)).json<{
      rateBasisPoints: number | null;
      packVersion: string;
    }>();
    const invoice = (await get(app, `/admin/platform-invoices/${invoiceId}`, finance.cookie)).json<{
      vatRateBasisPoints: number;
      vatPackVersion: string;
    }>();
    expect(vat.rateBasisPoints).toBe(invoice.vatRateBasisPoints);
    expect(vat.packVersion).toBe(invoice.vatPackVersion);
  });

  it('gives the organisation the VAT its invoice used, so its estimate matches the invoice', async () => {
    const overview = (await get(app, '/billing', tenantA.cookie)).json<{
      plan: { priceMinorUnits: number };
      subscription: { customPriceMinorUnits: number | null; customPriceEndsAt: string | null };
      usage: { openBranches: number };
      vat: { rateBasisPoints: number | null; packVersion: string } | null;
    }>();
    const invoice = (await get(app, `/billing/invoices/${invoiceId}`, tenantA.cookie)).json<{
      vatRateBasisPoints: number;
      vatPackVersion: string;
      totalMinor: number;
    }>();
    expect(overview.vat).toMatchObject({
      rateBasisPoints: invoice.vatRateBasisPoints,
      packVersion: invoice.vatPackVersion,
    });
    const { customPriceMinorUnits, customPriceEndsAt } = overview.subscription;
    const unitAmountMinor = platformBranchPriceMinor(
      overview.plan.priceMinorUnits,
      {
        customPriceMinorUnits,
        customPriceEndsAt: customPriceEndsAt ? new Date(customPriceEndsAt) : null,
      },
      clock.now(),
    );
    const estimate = pricePlatformLines(
      [{ description: 'Estimate', quantity: overview.usage.openBranches, unitAmountMinor }],
      invoice.vatRateBasisPoints,
    );
    expect(estimate.totalMinor).toBe(invoice.totalMinor);
  });

  it('takes partial payments, refuses paid until covered, then marks paid', async () => {
    const { totalMinor } = await adminInvoice(invoiceId);
    const half = Math.floor(totalMinor / 2);
    const pay = (amountMinor: number) =>
      adminPost(
        app,
        `/admin/platform-invoices/${invoiceId}/payments`,
        {
          amountMinor,
          receivedOn: clock.now().toISOString().slice(0, 10),
          bankReference: 'SYNTH-REF-000',
          bankName: 'Synthetic Bank',
          reason: 'Bank statement line',
        },
        finance.cookie,
      );
    const markPaid = () =>
      adminPost(
        app,
        `/admin/platform-invoices/${invoiceId}/mark-paid`,
        { reason: 'Payments cover the total' },
        finance.cookie,
      );

    expect((await pay(half)).statusCode).toBe(200);
    expect((await adminInvoice(invoiceId)).paymentStatus).toBe('part_paid');
    expect((await markPaid()).json()).toMatchObject({ error: { code: 'conflict' } });
    expect((await pay(totalMinor - half + 1)).json()).toMatchObject({
      error: { code: 'conflict' },
    });
    expect((await pay(totalMinor - half)).statusCode).toBe(200);
    expect((await markPaid()).statusCode).toBe(200);
    expect((await adminInvoice(invoiceId)).paymentStatus).toBe('paid');

    const detail = await get(app, `/billing/invoices/${invoiceId}`, tenantA.cookie);
    expect(detail.json<{ payments: unknown[] }>().payments).toHaveLength(2);
  });

  it('numbers credit notes in their own series, one after another, up to the total', async () => {
    const { totalMinor } = await adminInvoice(invoiceId);
    const credit = (amountMinor: number) =>
      adminPost(
        app,
        `/admin/platform-invoices/${invoiceId}/credit-notes`,
        { amountMinor, reason: 'Synthetic correction' },
        finance.cookie,
      );
    const first = await credit(100);
    const second = await credit(totalMinor - 100);
    expect(first.statusCode, first.body).toBe(200);
    expect(second.statusCode, second.body).toBe(200);
    const [firstNumber, secondNumber] = [first, second].map(
      (response) => response.json<{ number: string }>().number,
    );
    expect(firstNumber).toMatch(/^AOS-CN-/);
    expect(sequenceOf(secondNumber ?? '')).toBe(sequenceOf(firstNumber ?? '') + 1);
    expect((await credit(1)).json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('gives invoices issued at the same time different numbers with no gap', async () => {
    const drafts = await Promise.all(
      [1, 2].map(async () => {
        const drafted = await adminPost(
          app,
          `/admin/tenants/${tenantB.organisationId}/platform-invoices`,
          {
            periodStart: '2027-01-01',
            periodEnd: '2027-01-31',
            planLine: true,
            lines: [],
            reason: 'Monthly invoice',
          },
          finance.cookie,
        );
        return drafted.json<{ invoiceId: string }>().invoiceId;
      }),
    );
    const issue = (id: string) =>
      adminPost(app, `/admin/platform-invoices/${id}/issue`, { reason: 'Checked' }, finance.cookie);
    const first = await Promise.all(drafts.map(issue));
    // A lost race is refused as a conflict to retry; retry those once, as a person would.
    for (const [index, response] of first.entries()) {
      if (response.statusCode === 409) await issue(drafts[index] ?? '');
    }
    const numbers = await Promise.all(drafts.map(async (id) => (await adminInvoice(id)).number));
    const sequences = numbers.map(sequenceOf).sort((a, b) => a - b);
    expect(sequences[1]).toBe((sequences[0] ?? 0) + 1);
  });
});

describe('the Dodo rail', () => {
  const CUSTOMER = 'cus_synthetic_int_000';
  let tenant: { organisationId: string; cookie: string };

  beforeAll(async () => {
    tenant = await createTenant('billing-dodo', {
      billingRail: 'dodo',
      planCode: 'intl-office-monthly',
    });
    // As the checkout job does once Dodo has created the customer.
    await runWithContext({ requestId: 'test', actor: systemActor(tenant.organisationId) }, () =>
      db.tenant.subscription.updateMany({ data: { dodoCustomerId: CUSTOMER } }),
    );
  });

  function deliver(eventId: string) {
    const raw = JSON.stringify({
      business_id: 'bus_synthetic_000',
      type: 'subscription.active',
      timestamp: clock.now().toISOString(),
      data: {
        subscription_id: 'sub_synthetic_int_000',
        status: 'active',
        product_id: 'pdt_synthetic_000',
        quantity: 1,
        recurring_pre_tax_amount: 19_900,
        currency: 'USD',
        next_billing_date: '2027-02-10T00:00:00.000Z',
        customer: {
          customer_id: CUSTOMER,
          name: 'Synthetic Consultancy',
          email: 'owner@synthetic.invalid',
          metadata: { [DODO_ORGANISATION_METADATA_KEY]: tenant.organisationId },
        },
      },
    });
    return app.inject({
      method: 'POST',
      url: '/api/webhooks/dodo',
      payload: raw,
      headers: {
        'content-type': 'application/json',
        ...signLikeDodo(raw, WEBHOOK_KEY, eventId, clock.now()),
      },
    });
  }

  const runJobs = () =>
    createJobRunner(
      {
        db,
        jobs: createJobRegistry(
          billingJobs({
            setup: billing.dodo,
            findPlan: createPlanLookup(db.global),
            directory: db.directory,
          }),
        ),
        logger: createLogger({ level: 'silent', pretty: false }),
        reportError: () => Promise.resolve(),
        clock: clock.now,
        organisationIds: () => Promise.resolve([tenant.organisationId]),
      },
      { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId: 'billing-int-test', concurrency: 1 },
    ).runDue();

  it('applies a signed event to the subscription mirror once', async () => {
    const eventId = `evt_synthetic_${randomBytes(6).toString('hex')}`;
    expect((await deliver(eventId)).statusCode).toBe(200);
    expect(await runJobs()).toBe(1);

    const overview = await get(app, '/billing', tenant.cookie);
    expect(overview.json()).toMatchObject({ billingRail: 'dodo', dodo: { status: 'active' } });
    const adminView = await get(
      app,
      `/admin/tenants/${tenant.organisationId}/billing`,
      finance.cookie,
    );
    // The same display name the organisation's billing page shows, beside the code.
    const tenantPlanName = overview.json<{ subscription: { planName: string | null } }>()
      .subscription.planName;
    expect(tenantPlanName).toEqual(expect.any(String));
    expect(adminView.json()).toMatchObject({ subscription: { planName: tenantPlanName } });
    // The draft plan has no Dodo product yet, so the mirror cannot match it.
    expect(adminView.json()).toMatchObject({
      dodo: { subscriptionId: 'sub_synthetic_int_000', status: 'active' },
      dodoMismatch: true,
      dodoMismatchReasons: ['plan'],
    });

    expect((await deliver(eventId)).statusCode).toBe(200);
    expect(await runJobs()).toBe(0);
    const stored = await runWithContext(
      { requestId: 'test', actor: systemActor(tenant.organisationId) },
      () => db.tenant.billingEvent.count({ where: { providerEventId: eventId } }),
    );
    expect(stored).toBe(1);
  });

  it('applies an event while the organisation is suspended: paying is how it comes back', async () => {
    const setStatus = (status: 'active' | 'suspended') =>
      db.global.organisation.update({
        where: { id: tenant.organisationId },
        data: { status },
        select: { id: true },
      });
    const eventId = `evt_synthetic_${randomBytes(6).toString('hex')}`;
    await setStatus('suspended');
    try {
      expect((await deliver(eventId)).statusCode).toBe(200);
      expect(await runJobs()).toBe(1);
      const applied = await runWithContext(
        { requestId: 'test', actor: systemActor(tenant.organisationId) },
        () =>
          db.tenant.billingEvent.findFirst({
            where: { providerEventId: eventId },
            select: { outcome: true },
          }),
      );
      expect(applied?.outcome).toBe('applied');
    } finally {
      await setStatus('active');
    }
  });

  it('names the plan from the plans collection and offers card payment', async () => {
    const overview = (await get(app, '/billing', tenant.cookie)).json<{
      plan: { name: string };
      subscription: { planCode: string; planName: string | null };
      cardPaymentAvailable: boolean;
    }>();
    expect(overview.subscription.planCode).toBe('intl-office-monthly');
    expect(overview.subscription.planName).toBe(overview.plan.name);
    expect(overview.cardPaymentAvailable).toBe(true);
  });

  it('keeps the subscription mirror from another organisation', async () => {
    const other = await createTenant('billing-dodo-other');
    const overview = await get(app, '/billing', other.cookie);
    expect(overview.json()).toMatchObject({
      billingRail: 'npr',
      cardPaymentAvailable: false,
      dodo: null,
    });
  });
});
