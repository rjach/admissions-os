import { ORGANISATION_SUSPENDED_MESSAGE } from '@aos/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { illustrationIn, page } from '@/test/synthetic-records';
import {
  BILLING_OVERVIEW,
  DODO_OFF_OVERVIEW,
  DODO_OVERVIEW,
  INVOICE_DETAIL,
  INVOICE_ID,
  INVOICE_SUMMARY,
  NO_PLAN_OVERVIEW,
  PLAN_CHANGE,
  SYNTHETIC_CHECKOUT_URL,
} from '@/test/synthetic-settings';

const FIRST_RENDER_WAIT = { timeout: 3000 };
/** Longer than the two-second poll of a payment page being prepared. */
const POLL_WAIT = { timeout: 5000 };
const OVERVIEW = 'GET /billing';
const INVOICES = 'GET /billing/invoices';
const PLAN_CHANGES = 'GET /billing/plan-changes';
const CHECKOUT_GET = 'GET /billing/checkout';
const CHECKOUT_POST = 'POST /billing/checkout';
const DETAIL = `GET /billing/invoices/${INVOICE_ID}`;
const FINANCE = sessionAs({ role: 'finance' });

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION) {
  return {
    'GET /auth/session': ok(session),
    [OVERVIEW]: ok(BILLING_OVERVIEW),
    [INVOICES]: page([INVOICE_SUMMARY]),
    [PLAN_CHANGES]: page([PLAN_CHANGE]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('the billing page', () => {
  it('shows a skeleton while billing loads', async () => {
    fakeApi(routes({ [OVERVIEW]: 'never' }));
    renderApp('/settings/billing');
    expect(
      await screen.findByRole('status', { name: 'Loading billing' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [OVERVIEW]: apiError('internal') }));
    renderApp('/settings/billing');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows no access to a counsellor and asks the API nothing', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'counsellor' })));
    renderApp('/settings/billing');
    expect(
      await screen.findByRole('heading', { name: /do not have access/ }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(api.callsTo(OVERVIEW)).toHaveLength(0);
  });

  it('shows finance the plan, usage against it and the invoices, with no card payment', async () => {
    fakeApi(routes({}, FINANCE));
    renderApp('/settings/billing');
    expect(
      await screen.findByText('Synthetic Standard', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText('4 of 10 seats')).toBeInTheDocument();
    expect(screen.getByText('2, billed per open branch')).toBeInTheDocument();
    const invoices = screen.getByRole('list', { name: 'Invoices' });
    expect(within(invoices).getByRole('link', { name: 'AOS-2083/84-000001' })).toHaveAttribute(
      'href',
      `/settings/billing/invoices/${INVOICE_ID}`,
    );
    expect(within(invoices).getByText('Part paid')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pay by card' })).not.toBeInTheDocument();
  });

  it('says each plan change was made by Admissions OS support', async () => {
    fakeApi(routes());
    renderApp('/settings/billing');
    const changes = await screen.findByRole('list', { name: 'Plan changes' }, FIRST_RENDER_WAIT);
    expect(
      within(changes).getByText('From Synthetic Starter to Synthetic Standard'),
    ).toBeInTheDocument();
    expect(within(changes).queryByText(/synthetic-standard/)).not.toBeInTheDocument();
    expect(within(changes).getByText(/Changed by Admissions OS support/)).toBeInTheDocument();
  });

  it('falls back to the plan code when a plan has no name', async () => {
    fakeApi(
      routes({
        [PLAN_CHANGES]: page([
          { ...PLAN_CHANGE, fromPlanCode: null, fromPlanName: null, toPlanName: null },
        ]),
      }),
    );
    renderApp('/settings/billing');
    const changes = await screen.findByRole('list', { name: 'Plan changes' }, FIRST_RENDER_WAIT);
    expect(within(changes).getByText('Plan set to synthetic-standard')).toBeInTheDocument();
  });

  it('names the coming plan, not its code', async () => {
    const subscription = BILLING_OVERVIEW.subscription;
    if (!subscription) throw new Error('fixture has a subscription');
    fakeApi(
      routes({
        [OVERVIEW]: ok({
          ...BILLING_OVERVIEW,
          subscription: {
            ...subscription,
            pendingPlanCode: 'synthetic-growth',
            pendingPlanName: 'Synthetic Growth',
          },
        }),
      }),
    );
    renderApp('/settings/billing');
    expect(
      await screen.findByText(/Moves to the Synthetic Growth plan on/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(/synthetic-growth/)).not.toBeInTheDocument();
  });

  it('says there are no invoices yet, with a picture', async () => {
    fakeApi(routes({ [INVOICES]: page([]) }));
    renderApp('/settings/billing');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No invoices yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('says no plan is set up yet, with a picture', async () => {
    fakeApi(routes({ [OVERVIEW]: ok(NO_PLAN_OVERVIEW), [INVOICES]: page([]) }));
    renderApp('/settings/billing');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No plan set up yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('asks for a card payment page, waits while it is prepared, then offers it in a new tab', async () => {
    const api = fakeApi(
      routes({
        [OVERVIEW]: ok(DODO_OVERVIEW),
        [CHECKOUT_GET]: ok({ state: 'none', checkoutUrl: null }),
        [CHECKOUT_POST]: ok({ state: 'pending', checkoutUrl: null, subscriptionId: 'sub-1' }),
      }),
    );
    renderApp('/settings/billing');
    fireEvent.click(await screen.findByRole('button', { name: 'Pay by card' }, FIRST_RENDER_WAIT));
    expect(await screen.findByText(/Preparing the payment page on Dodo/)).toBeInTheDocument();
    expect(api.callsTo(CHECKOUT_POST)[0]?.body).toEqual({});
    api.answer(CHECKOUT_GET, ok({ state: 'ready', checkoutUrl: SYNTHETIC_CHECKOUT_URL }));
    const link = await screen.findByRole('link', { name: 'Open the payment page' }, POLL_WAIT);
    expect(link).toHaveAttribute('href', SYNTHETIC_CHECKOUT_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('never offers a payment page that is not on HTTPS', async () => {
    fakeApi(
      routes({
        [OVERVIEW]: ok(DODO_OVERVIEW),
        [CHECKOUT_GET]: ok({ state: 'ready', checkoutUrl: 'javascript:alert(1)' }),
      }),
    );
    renderApp('/settings/billing');
    expect(
      await screen.findByText(/payment page address was not as expected/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open the payment page' })).not.toBeInTheDocument();
  });

  it('says card payment is not switched on yet, with a picture, without asking for a page', async () => {
    const api = fakeApi(routes({ [OVERVIEW]: ok(DODO_OFF_OVERVIEW) }));
    renderApp('/settings/billing');
    const heading = await screen.findByRole(
      'heading',
      { name: 'Card payment is not available yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Pay by card' })).not.toBeInTheDocument();
    expect(api.callsTo(CHECKOUT_GET)).toHaveLength(0);
  });

  it('still says so when card payment is switched off after the page loaded', async () => {
    fakeApi(routes({ [OVERVIEW]: ok(DODO_OVERVIEW), [CHECKOUT_GET]: apiError('unavailable') }));
    renderApp('/settings/billing');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Card payment is not available yet' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('gives the suspension sentence when a request for a payment page is refused for it', async () => {
    fakeApi(
      routes({
        [OVERVIEW]: ok(DODO_OVERVIEW),
        [CHECKOUT_GET]: ok({ state: 'none', checkoutUrl: null }),
        [CHECKOUT_POST]: apiError('organisation_suspended'),
      }),
    );
    renderApp('/settings/billing');
    fireEvent.click(await screen.findByRole('button', { name: 'Pay by card' }, FIRST_RENDER_WAIT));
    expect(await screen.findByRole('alert')).toHaveTextContent(ORGANISATION_SUSPENDED_MESSAGE);
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('never asks for the payment page in a support session', async () => {
    const support = sessionAs({ support: { accessEndsAt: '2026-12-10T12:00:00.000Z' } });
    const api = fakeApi(routes({ [OVERVIEW]: ok(DODO_OVERVIEW) }, support));
    renderApp('/settings/billing');
    await screen.findByText('Synthetic Standard', {}, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Pay by card' })).not.toBeInTheDocument();
    expect(api.callsTo(CHECKOUT_GET)).toHaveLength(0);
  });
});

describe('one invoice from Admissions OS', () => {
  it('shows the invoice as it prints, with the seller, lines and payments', async () => {
    fakeApi(routes({ [DETAIL]: ok(INVOICE_DETAIL) }, FINANCE));
    renderApp(`/settings/billing/invoices/${INVOICE_ID}`);
    const invoice = await screen.findByRole(
      'article',
      { name: 'Invoice AOS-2083/84-000001' },
      FIRST_RENDER_WAIT,
    );
    expect(within(invoice).getByText('Synthetic Seller, not a real invoice')).toBeInTheDocument();
    expect(within(invoice).getByText('Synthetic Standard, 2 branches')).toBeInTheDocument();
    expect(within(invoice).getByText('VAT at 13%')).toBeInTheDocument();
    expect(within(invoice).getByText(/SYNTHETIC-REF-001/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
  });

  it('prints where to pay and the due date', async () => {
    fakeApi(
      routes(
        {
          [DETAIL]: ok({
            ...INVOICE_DETAIL,
            sellerBank: {
              bankName: 'Synthetic Bank',
              accountName: 'Synthetic Seller Account',
              accountNumber: 'SYNTHETIC-ACCOUNT-000',
              branch: 'Synthetic Branch',
            },
            dueOn: '2026-12-31',
          }),
        },
        FINANCE,
      ),
    );
    renderApp(`/settings/billing/invoices/${INVOICE_ID}`);
    const invoice = await screen.findByRole(
      'article',
      { name: 'Invoice AOS-2083/84-000001' },
      FIRST_RENDER_WAIT,
    );
    expect(within(invoice).getByText('Pay to')).toBeInTheDocument();
    expect(within(invoice).getByText('Synthetic Seller Account')).toBeInTheDocument();
    expect(within(invoice).getByText('Synthetic Bank, Synthetic Branch')).toBeInTheDocument();
    expect(within(invoice).getByText('Account number: SYNTHETIC-ACCOUNT-000')).toBeInTheDocument();
    expect(within(invoice).getByText('Due')).toBeInTheDocument();
    expect(within(invoice).getByText('31 Dec 2026')).toBeInTheDocument();
  });

  it('never prints Not set, a missing buyer PAN or the country pack version', async () => {
    fakeApi(routes({ [DETAIL]: ok(INVOICE_DETAIL) }, FINANCE));
    renderApp(`/settings/billing/invoices/${INVOICE_ID}`);
    const invoice = await screen.findByRole(
      'article',
      { name: 'Invoice AOS-2083/84-000001' },
      FIRST_RENDER_WAIT,
    );
    expect(within(invoice).queryByText(/Not set/)).not.toBeInTheDocument();
    expect(within(invoice).getAllByText(/^PAN:/)).toHaveLength(1);
    expect(within(invoice).queryByText(/country pack/)).not.toBeInTheDocument();
    expect(within(invoice).queryByText('Pay to')).not.toBeInTheDocument();
  });

  it('says an invoice that is not the organisation’s is not available, with a picture', async () => {
    fakeApi(routes({ [DETAIL]: apiError('not_found') }));
    renderApp(`/settings/billing/invoices/${INVOICE_ID}`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'This invoice is not available' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });
});
