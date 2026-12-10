import type { Figure, PackLibrary } from '@aos/shared/packs';
import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { dateOnly } from '../admin-billing';
import {
  discardPlatformInvoice,
  draftPlatformInvoice,
  issuePlatformCreditNote,
  issuePlatformInvoice,
  markPlatformInvoicePaid,
  recordPlatformPayment,
} from './platform-invoices.service';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const INVOICE = '111111111111111111111111';
const STAFF = 'dddddddddddddddddddddddd';
const NOW = new Date('2027-01-10T08:00:00.000Z');
const PACKS_DIRECTORY = new URL('../../../../../packs', import.meta.url).pathname;
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const VAT_FIGURE_CODE = 'np.vat.standard_rate';
/** A made-up rate for tests only. */
const SYNTHETIC_RATE_BPS = 1300;

const SELLER = { name: 'Synthetic Seller', panNumber: '000000000', address: 'Synthetic address' };
const BUYER = { name: 'Synthetic Consultancy', panNumber: null, address: null };
const BANK = {
  bankName: 'Synthetic Bank',
  accountName: 'Synthetic Seller',
  accountNumber: 'SYNTH-ACCOUNT-000',
  branch: 'Synthetic branch',
};
const INVOICING = { approved: true, seller: SELLER, bank: BANK, paymentDays: 15 };
const creditContext = () => ({ ...context, invoicing: INVOICING });

function packsWithVat(figure: Figure | null): PackLibrary {
  const np = packs.countries.get('np');
  if (!np) throw new Error('np pack missing');
  const others = np.figures.filter((each) => each.code !== VAT_FIGURE_CODE);
  const countries = new Map(packs.countries);
  countries.set('np', { ...np, figures: figure ? [...others, figure] : others });
  return { ...packs, countries };
}

const rate = (basisPoints: number): Figure => ({
  code: VAT_FIGURE_CODE,
  label_en: 'Synthetic VAT rate',
  value: { kind: 'rate', basis_points: basisPoints },
  source_ids: ['SYNTHETIC'],
  retrieved_on: '2026-12-07',
  confidence: 'L',
});

const vatPacks = packsWithVat(rate(SYNTHETIC_RATE_BPS));

const subscription = {
  planCode: 'np-office-monthly',
  pendingPlanCode: null,
  nextBillingDate: dateOnly('2027-02-01'),
  billingRail: 'npr',
  customPriceMinorUnits: null,
  customPriceEndsAt: null,
};

const plan = { name: 'Office', priceMinorUnits: 500_000, currency: 'NPR' };

const draft = {
  id: INVOICE,
  orgId: ORG,
  status: 'draft',
  number: null,
  totalMinor: 113_000,
  vatMinor: 13_000,
  creditedMinor: 0,
  receivedMinor: 0,
  paymentStatus: 'unpaid',
  vatRateBasisPoints: SYNTHETIC_RATE_BPS,
  currency: 'NPR',
  seller: null,
  buyer: null,
};

const issued = {
  ...draft,
  status: 'issued',
  number: 'AOS-2083/84-000001',
  seller: SELLER,
  buyer: BUYER,
};

function fakeDb(options: { invoice?: object | null; series?: object[] } = {}) {
  const fakes = {
    organisation: {
      findUnique: vi.fn().mockResolvedValue({ id: ORG, name: 'Synthetic Consultancy' }),
    },
    organisationProfile: { findFirst: vi.fn().mockResolvedValue(null) },
    subscription: { findFirst: vi.fn().mockResolvedValue(subscription) },
    plan: { findUnique: vi.fn().mockResolvedValue(plan) },
    branch: {
      count: vi.fn().mockResolvedValue(2),
      findMany: vi.fn().mockResolvedValue([{ address: null }]),
    },
    platformInvoice: {
      findUnique: vi.fn().mockResolvedValue(options.invoice ?? null),
      create: vi.fn().mockResolvedValue({ id: INVOICE }),
      update: vi.fn().mockResolvedValue({ id: INVOICE }),
    },
    platformPayment: { create: vi.fn().mockResolvedValue({ id: 'p1' }) },
    platformCreditNote: { create: vi.fn().mockResolvedValue({ id: 'c1' }) },
    platformInvoiceSeries: {
      findMany: vi
        .fn()
        .mockResolvedValue(options.series ?? [{ id: 's1', fiscalYearLabel: '2083/84' }]),
      update: vi.fn().mockResolvedValue({ nextNumber: 8 }),
    },
  };
  return { db: fakes as unknown as AdminTransaction, fakes };
}

const context = { staffId: STAFF, now: NOW };
const draftBody = {
  periodStart: '2027-01-01',
  periodEnd: '2027-01-31',
  planLine: true,
  lines: [],
  reason: 'Monthly invoice',
};

function firstCallData(mock: { mock: { calls: unknown[][] } }): Record<string, unknown> {
  const argument = mock.mock.calls[0]?.[0] as { data: Record<string, unknown> } | undefined;
  if (!argument) throw new Error('not called');
  return argument.data;
}

describe('draftPlatformInvoice', () => {
  const draftContext = { ...context, organisationId: ORG, packs: vatPacks };

  it('prices the plan for each open branch, with VAT per line from the pack', async () => {
    const { db, fakes } = fakeDb();
    await draftPlatformInvoice(db, draftBody, draftContext);
    expect(firstCallData(fakes.platformInvoice.create)).toMatchObject({
      orgId: ORG,
      status: 'draft',
      subtotalMinor: 1_000_000,
      vatMinor: 130_000,
      totalMinor: 1_130_000,
      vatRateBasisPoints: SYNTHETIC_RATE_BPS,
      vatPackCode: 'np',
      lines: [expect.objectContaining({ quantity: 2, unitAmountMinor: 500_000 })],
    });
  });

  it('prints the period on the plan line in the invoice’s date format', async () => {
    const { db, fakes } = fakeDb();
    await draftPlatformInvoice(db, draftBody, draftContext);
    const lines = firstCallData(fakes.platformInvoice.create).lines as { description: string }[];
    expect(lines[0]?.description).toMatch(/, per branch, 1 Jan 2027 to 31 Jan 2027$/);
  });

  it('records the np pack version the VAT came from', async () => {
    const { db, fakes } = fakeDb();
    await draftPlatformInvoice(db, draftBody, draftContext);
    expect(firstCallData(fakes.platformInvoice.create).vatPackVersion).toBe(
      vatPacks.countries.get('np')?.manifest.version,
    );
  });

  it('uses the custom price while it lasts past the period start', async () => {
    const { db, fakes } = fakeDb();
    fakes.subscription.findFirst.mockResolvedValue({
      ...subscription,
      customPriceMinorUnits: 300_000,
      customPriceEndsAt: dateOnly('2027-01-02'),
    });
    await draftPlatformInvoice(db, draftBody, draftContext);
    expect(firstCallData(fakes.platformInvoice.create).subtotalMinor).toBe(600_000);
  });

  it('uses the plan price once the custom price has ended by the period start', async () => {
    const { db, fakes } = fakeDb();
    fakes.subscription.findFirst.mockResolvedValue({
      ...subscription,
      customPriceMinorUnits: 300_000,
      customPriceEndsAt: dateOnly('2027-01-01'),
    });
    await draftPlatformInvoice(db, draftBody, draftContext);
    expect(firstCallData(fakes.platformInvoice.create).subtotalMinor).toBe(1_000_000);
  });

  it('adds lines entered by hand, rounding VAT half up on each', async () => {
    const { db, fakes } = fakeDb();
    await draftPlatformInvoice(
      db,
      {
        ...draftBody,
        planLine: false,
        lines: [{ description: 'Pro-rata upgrade', quantity: 1, unitAmountMinor: 50 }],
      },
      draftContext,
    );
    // 13 % of 50 paisa is 6.5, rounded half up to 7.
    expect(firstCallData(fakes.platformInvoice.create)).toMatchObject({
      subtotalMinor: 50,
      vatMinor: 7,
      totalMinor: 57,
    });
  });

  it('refuses an organisation on the Dodo rail', async () => {
    const { db, fakes } = fakeDb();
    fakes.subscription.findFirst.mockResolvedValue({ ...subscription, billingRail: 'dodo' });
    await expect(draftPlatformInvoice(db, draftBody, draftContext)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(fakes.platformInvoice.create).not.toHaveBeenCalled();
  });

  it('refuses when the pack has no settled VAT rate', async () => {
    const { db } = fakeDb();
    await expect(
      draftPlatformInvoice(db, draftBody, { ...draftContext, packs: packsWithVat(null) }),
    ).rejects.toMatchObject({
      code: 'conflict',
      issues: expect.arrayContaining([{ path: 'vat', message: 'vat_rate_unavailable' }]) as unknown,
    });
  });

  it('refuses an organisation with no open branch', async () => {
    const { db, fakes } = fakeDb();
    fakes.branch.count.mockResolvedValue(0);
    await expect(draftPlatformInvoice(db, draftBody, draftContext)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('answers not_found for an organisation that does not exist', async () => {
    const { db, fakes } = fakeDb();
    fakes.organisation.findUnique.mockResolvedValue(null);
    await expect(draftPlatformInvoice(db, draftBody, draftContext)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('issuePlatformInvoice', () => {
  const issueContext = { ...context, packs: vatPacks, invoicing: INVOICING };

  it('takes the next number and copies the seller and buyer as issued', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    await issuePlatformInvoice(db, INVOICE, issueContext);
    expect(firstCallData(fakes.platformInvoice.update)).toMatchObject({
      status: 'issued',
      number: 'AOS-2083/84-000007',
      fiscalYearLabel: '2083/84',
      seller: SELLER,
      buyer: { name: 'Synthetic Consultancy', panNumber: null, address: null },
      issuedByStaffId: STAFF,
    });
  });

  it('prints the legal name and VAT number from the profile when set', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    fakes.organisationProfile.findFirst.mockResolvedValue({
      legalName: 'Synthetic Consultancy Pvt Ltd',
      vatNumber: 'SYNTH-VAT-000',
    });
    await issuePlatformInvoice(db, INVOICE, issueContext);
    expect(firstCallData(fakes.platformInvoice.update).buyer).toMatchObject({
      name: 'Synthetic Consultancy Pvt Ltd',
      panNumber: 'SYNTH-VAT-000',
    });
  });

  it('refuses without our seller details', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    await expect(
      issuePlatformInvoice(db, INVOICE, {
        ...issueContext,
        invoicing: { ...INVOICING, seller: null },
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(fakes.platformInvoiceSeries.update).not.toHaveBeenCalled();
  });

  it('refuses without our bank details', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    await expect(
      issuePlatformInvoice(db, INVOICE, {
        ...issueContext,
        invoicing: { ...INVOICING, bank: null },
      }),
    ).rejects.toMatchObject({
      code: 'unavailable',
      issues: [{ path: 'bank', message: 'bank_details_missing' }],
    });
    expect(fakes.platformInvoiceSeries.update).not.toHaveBeenCalled();
  });

  it('refuses until the accountant’s sign-off is recorded, taking no number', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    await expect(
      issuePlatformInvoice(db, INVOICE, {
        ...issueContext,
        invoicing: { ...INVOICING, approved: false },
      }),
    ).rejects.toMatchObject({ code: 'platform_invoicing_not_approved' });
    expect(fakes.platformInvoiceSeries.update).not.toHaveBeenCalled();
    expect(fakes.platformInvoice.update).not.toHaveBeenCalled();
  });

  it('copies our bank details and a due date the payment term after the issue day', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    await issuePlatformInvoice(db, INVOICE, issueContext);
    expect(firstCallData(fakes.platformInvoice.update)).toMatchObject({
      sellerBank: BANK,
      dueOn: dateOnly('2027-01-25'),
    });
  });

  it('refuses when the VAT rate changed since the draft', async () => {
    const { db } = fakeDb({ invoice: draft });
    await expect(
      issuePlatformInvoice(db, INVOICE, { ...issueContext, packs: packsWithVat(rate(1800)) }),
    ).rejects.toMatchObject({ issues: [{ path: 'vat', message: 'rate_changed' }] });
  });

  it('refuses with no current fiscal year', async () => {
    const { db, fakes } = fakeDb({ invoice: draft, series: [] });
    await expect(issuePlatformInvoice(db, INVOICE, issueContext)).rejects.toMatchObject({
      issues: [{ path: 'fiscal_year', message: 'no_current_fiscal_year' }],
    });
    expect(fakes.platformInvoice.update).not.toHaveBeenCalled();
  });

  it('refuses an invoice already issued: issued invoices are never changed', async () => {
    const { db, fakes } = fakeDb({ invoice: issued });
    await expect(issuePlatformInvoice(db, INVOICE, issueContext)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(fakes.platformInvoice.update).not.toHaveBeenCalled();
  });

  it('answers not_found for an unknown invoice', async () => {
    const { db } = fakeDb({ invoice: null });
    await expect(issuePlatformInvoice(db, INVOICE, issueContext)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('discardPlatformInvoice', () => {
  it('discards a draft', async () => {
    const { db, fakes } = fakeDb({ invoice: draft });
    await discardPlatformInvoice(db, INVOICE, context);
    expect(firstCallData(fakes.platformInvoice.update)).toMatchObject({ status: 'discarded' });
  });

  it('refuses an issued invoice', async () => {
    const { db } = fakeDb({ invoice: issued });
    await expect(discardPlatformInvoice(db, INVOICE, context)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});

describe('recordPlatformPayment', () => {
  const payment = {
    amountMinor: 50_000,
    receivedOn: '2027-01-09',
    bankReference: 'SYNTH-REF-000',
    bankName: 'Synthetic Bank',
    reason: 'Bank statement line',
  };

  it('records a partial payment and marks the invoice part paid', async () => {
    const { db, fakes } = fakeDb({ invoice: issued });
    await recordPlatformPayment(db, INVOICE, payment, context);
    expect(firstCallData(fakes.platformPayment.create)).toMatchObject({
      orgId: ORG,
      amountMinor: 50_000,
      bankReference: 'SYNTH-REF-000',
    });
    expect(firstCallData(fakes.platformInvoice.update)).toEqual({
      receivedMinor: 50_000,
      paymentStatus: 'part_paid',
    });
  });

  it('accepts exactly what is outstanding', async () => {
    const { db, fakes } = fakeDb({ invoice: { ...issued, receivedMinor: 63_000 } });
    await recordPlatformPayment(db, INVOICE, payment, context);
    expect(firstCallData(fakes.platformInvoice.update)).toMatchObject({ receivedMinor: 113_000 });
  });

  it('refuses one paisa more than is outstanding', async () => {
    const { db } = fakeDb({ invoice: { ...issued, receivedMinor: 63_001 } });
    await expect(recordPlatformPayment(db, INVOICE, payment, context)).rejects.toMatchObject({
      issues: [{ path: 'amount', message: 'exceeds_outstanding' }],
    });
  });

  it('counts credit notes against what is outstanding', async () => {
    const { db } = fakeDb({ invoice: { ...issued, creditedMinor: 100_000 } });
    await expect(recordPlatformPayment(db, INVOICE, payment, context)).rejects.toMatchObject({
      issues: [{ path: 'amount', message: 'exceeds_outstanding' }],
    });
  });

  it('refuses a payment received in the future', async () => {
    const { db } = fakeDb({ invoice: issued });
    await expect(
      recordPlatformPayment(db, INVOICE, { ...payment, receivedOn: '2027-01-11' }, context),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('refuses a draft', async () => {
    const { db } = fakeDb({ invoice: draft });
    await expect(recordPlatformPayment(db, INVOICE, payment, context)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('refuses an invoice already marked paid', async () => {
    const { db } = fakeDb({ invoice: { ...issued, paymentStatus: 'paid' } });
    await expect(recordPlatformPayment(db, INVOICE, payment, context)).rejects.toMatchObject({
      issues: [{ path: 'payment_status', message: 'paid' }],
    });
  });
});

describe('markPlatformInvoicePaid', () => {
  it('marks paid once payments cover the total', async () => {
    const { db, fakes } = fakeDb({ invoice: { ...issued, receivedMinor: 113_000 } });
    await markPlatformInvoicePaid(db, INVOICE, context);
    expect(firstCallData(fakes.platformInvoice.update)).toMatchObject({
      paymentStatus: 'paid',
      paidByStaffId: STAFF,
    });
  });

  it('marks paid once payments cover the total less credit notes', async () => {
    const { db, fakes } = fakeDb({
      invoice: { ...issued, creditedMinor: 13_000, receivedMinor: 100_000 },
    });
    await markPlatformInvoicePaid(db, INVOICE, context);
    expect(fakes.platformInvoice.update).toHaveBeenCalled();
  });

  it('refuses while payments fall short by one paisa', async () => {
    const { db } = fakeDb({ invoice: { ...issued, receivedMinor: 112_999 } });
    await expect(markPlatformInvoicePaid(db, INVOICE, context)).rejects.toMatchObject({
      issues: [{ path: 'payment', message: 'not_covered' }],
    });
  });

  it('refuses an invoice already paid', async () => {
    const { db } = fakeDb({ invoice: { ...issued, paymentStatus: 'paid' } });
    await expect(markPlatformInvoicePaid(db, INVOICE, context)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});

describe('issuePlatformCreditNote', () => {
  it('refuses until the accountant’s sign-off is recorded, taking no number', async () => {
    const { db, fakes } = fakeDb({ invoice: issued });
    await expect(
      issuePlatformCreditNote(
        db,
        INVOICE,
        { amountMinor: 1, reason: 'Synthetic reason' },
        { ...context, invoicing: { ...INVOICING, approved: false } },
      ),
    ).rejects.toMatchObject({ code: 'platform_invoicing_not_approved' });
    expect(fakes.platformInvoiceSeries.update).not.toHaveBeenCalled();
  });

  it('splits the credit in the invoice proportion and takes a credit note number', async () => {
    const { db, fakes } = fakeDb({ invoice: issued });
    const result = await issuePlatformCreditNote(
      db,
      INVOICE,
      { amountMinor: 113_000, reason: 'Wrong branch count' },
      creditContext(),
    );
    expect(result.number).toBe('AOS-CN-2083/84-000007');
    expect(firstCallData(fakes.platformCreditNote.create)).toMatchObject({
      invoiceNumber: 'AOS-2083/84-000001',
      subtotalMinor: 100_000,
      vatMinor: 13_000,
      totalMinor: 113_000,
      seller: SELLER,
      buyer: BUYER,
    });
    expect(firstCallData(fakes.platformInvoice.update)).toEqual({ creditedMinor: 113_000 });
  });

  it('allows up to the total less earlier credit notes', async () => {
    const { db } = fakeDb({ invoice: { ...issued, creditedMinor: 13_000 } });
    await expect(
      issuePlatformCreditNote(
        db,
        INVOICE,
        { amountMinor: 100_000, reason: 'Rest' },
        creditContext(),
      ),
    ).resolves.toMatchObject({ creditNoteId: 'c1' });
  });

  it('refuses one paisa more than the room left', async () => {
    const { db, fakes } = fakeDb({ invoice: { ...issued, creditedMinor: 13_000 } });
    await expect(
      issuePlatformCreditNote(
        db,
        INVOICE,
        { amountMinor: 100_001, reason: 'Too much' },
        creditContext(),
      ),
    ).rejects.toMatchObject({ issues: [{ path: 'amount', message: 'exceeds_credit_room' }] });
    expect(fakes.platformInvoiceSeries.update).not.toHaveBeenCalled();
  });

  it('refuses a draft', async () => {
    const { db } = fakeDb({ invoice: draft });
    await expect(
      issuePlatformCreditNote(db, INVOICE, { amountMinor: 1, reason: 'Draft' }, creditContext()),
    ).rejects.toMatchObject({ code: 'conflict' });
  });
});
