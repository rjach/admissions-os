import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { SCHEDULE } from '@/test/synthetic-fees';

const VAT_TERMS = {
  vatNumber: 'SYNTHETIC-VAT-000',
  rateBasisPoints: 1000,
  packCode: 'np',
  packVersion: '0.0.0',
  unavailableReason: null,
};
const PACK = {
  name: 'Synthetic country',
  version: '0.1.0',
  status: 'draft',
  nextReview: '2027-03-05',
  reviewOverdue: false,
};
const fee = (amountMinor: number, currency: string) => ({
  amountMinor,
  currency,
  effectiveFrom: null,
  retrievedOn: '2026-12-05',
});
const SOURCE = {
  id: 'S1',
  title: 'Synthetic source',
  type: 'primary',
  urls: ['https://source.synthetic.invalid/'],
  retrievedOn: '2026-12-05',
};
const REFERENCE = {
  noc: { pack: PACK, documents: [], fee: fee(12_300, 'NPR'), sources: [SOURCE] },
  visaCharge: {
    pack: { ...PACK, reviewOverdue: true },
    fee: fee(45_600, 'AUD'),
    sources: [SOURCE],
  },
};

function open(overrides: Record<string, unknown> = {}) {
  fakeApi({
    'GET /auth/session': ok(OWNER_SESSION),
    'GET /fee-schedule?status=active&limit=100': SCHEDULE,
    'GET /fees/vat-terms': ok(VAT_TERMS),
    'GET /tools/reference': ok(REFERENCE),
    ...overrides,
  });
  renderApp('/tools/quote');
}

describe('quote builder', () => {
  it('starts empty, with nothing to print', async () => {
    open();
    expect(await screen.findByText('Nothing in the quote yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
  });

  it('adds VAT to our fees and keeps a cost in another currency apart', async () => {
    open();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Synthetic counselling fee/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /NOC fee/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Health insurance (OSHC)' }), {
      target: { value: '500' },
    });

    const quote = screen.getByRole('article', { name: 'Quote' });
    const totals = within(quote).getByRole('list', { name: 'Total for what is listed' });
    // 25,000.00 plus 10 % VAT, plus the NOC fee of 123.00.
    expect(totals).toHaveTextContent('NPR 27,623.00');
    expect(totals).toHaveTextContent('AUD 500.00');
    expect(quote).toHaveTextContent('50% of what was paid for this fee is refunded');
    expect(quote).toHaveTextContent('Read on 5 Dec 2026. Not yet confirmed.');
    expect(quote).toHaveTextContent('https://noc.moest.gov.np/');
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
  });

  it('does not offer a charge from information past its review date', async () => {
    open();
    expect(await screen.findByRole('checkbox', { name: /NOC fee/ })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /visa application/ })).not.toBeInTheDocument();
    expect(screen.getByText(/A government charge is missing/)).toBeInTheDocument();
  });

  it('shows no quote while the VAT rate of a chosen fee is not confirmed', async () => {
    open({
      'GET /fees/vat-terms': ok({
        ...VAT_TERMS,
        rateBasisPoints: null,
        unavailableReason: 'rate_unavailable',
      }),
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Synthetic counselling fee/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('cannot carry VAT');
    expect(screen.queryByRole('article', { name: 'Quote' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
  });

  it('says what is wrong with an amount and holds the quote back', async () => {
    open();
    const field = await screen.findByRole('textbox', { name: 'Health examination' });
    fireEvent.change(field, { target: { value: 'about 500' } });
    expect(field).toHaveAccessibleDescription('Write the amount, such as 25000.');
    expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
  });

  it('is closed to a role that may not read fees', async () => {
    open({ 'GET /auth/session': ok(sessionAs({ role: 'front_desk' })) });
    expect(await screen.findByRole('heading', { name: /access/i })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('offers a retry when the schedule cannot be loaded', async () => {
    open({ 'GET /fee-schedule?status=active&limit=100': apiError('internal') });
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
