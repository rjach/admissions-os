import { chooseDatePreset, chooseOption } from '@aos/ui/test';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { SCHEDULE } from '@/test/synthetic-fees';

const PACK = {
  name: 'Synthetic country',
  version: '0.1.0',
  status: 'draft',
  nextReview: '2027-03-05',
  reviewOverdue: false,
};
const SOURCE = {
  id: 'S1',
  title: 'Synthetic source',
  type: 'secondary',
  urls: ['https://www.source.synthetic.invalid/', 'https://wwwx.synthetic.invalid/'],
  retrievedOn: '2026-12-05',
};
const REFERENCE = {
  noc: {
    pack: PACK,
    documents: [{ documentType: 'xx.id', name: 'Synthetic certificate', onlyWhen: null }],
    fee: {
      amountMinor: 12300,
      currency: 'NPR',
      effectiveFrom: null,
      retrievedOn: '2026-12-05',
    },
    sources: [SOURCE],
  },
  visaCharge: { pack: { ...PACK, reviewOverdue: true }, fee: null, sources: [SOURCE] },
  visaRules: {
    pack: PACK,
    rules: [
      {
        code: 'au.apply.location',
        text: 'Synthetic location rule',
        effectiveFrom: null,
        sources: [SOURCE],
      },
      {
        code: 'au.apply.onshore_exemptions',
        text: 'Synthetic onshore exceptions',
        effectiveFrom: null,
        sources: [SOURCE],
      },
      {
        code: 'au.family.include',
        text: 'Synthetic family exception',
        effectiveFrom: null,
        sources: [SOURCE],
      },
    ],
    funds: {
      student: {
        amountMinor: 10000,
        currency: 'AUD',
        effectiveFrom: null,
        retrievedOn: '2026-12-05',
      },
      partner: {
        amountMinor: 2000,
        currency: 'AUD',
        effectiveFrom: null,
        retrievedOn: '2026-12-05',
      },
      child: { amountMinor: 1000, currency: 'AUD', effectiveFrom: null, retrievedOn: '2026-12-05' },
      sources: [SOURCE],
    },
  },
  englishScores: {
    pack: PACK,
    scores: [
      {
        code: 'xx.pte',
        name: 'Synthetic score test',
        testFrom: '2025-08-07',
        testThrough: null,
        standard: '47',
        elicos10OrPathway: '39',
        elicos20: '31',
      },
    ],
    sources: [SOURCE],
  },
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    'GET /tools/reference': ok(REFERENCE),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('tools', () => {
  it('links the Area 10 tools', async () => {
    fakeApi(routes());
    renderApp('/tools');
    const list = await screen.findByRole('list', { name: 'Tools' });
    expect(within(list).getAllByRole('link')).toHaveLength(11);
    expect(within(list).getAllByText('Coming soon')).toHaveLength(5);
  });

  it('opens official pages in a new tab without a handle on this one', async () => {
    fakeApi(routes());
    renderApp('/tools/quick-links');
    const link = await screen.findByRole('link', { name: /NOC portal/ });
    expect(link).toHaveAttribute('href', 'https://noc.moest.gov.np/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(
      screen.getByRole('link', { name: /Renewed education consultancies list/ }),
    ).toHaveAttribute(
      'href',
      'https://moest.gov.np/content/13606/a-w-notice-regarding-publication-of-list-of-educational/',
    );
    expect(screen.getByRole('link', { name: /Nepal Gazette/ })).toHaveAttribute(
      'href',
      'https://www.dop.gov.np/pages/nepal-gazette-collection-main-table-of-contents-book/',
    );
  });

  it('shows the NOC documents, the fee and that the information is a draft', async () => {
    fakeApi(routes());
    renderApp('/tools/noc');
    expect(await screen.findByText('Synthetic certificate')).toBeInTheDocument();
    expect(screen.getByText('NPR 123.00')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('has not been reviewed');
    expect(screen.getByRole('note')).toHaveTextContent('5 Mar 2027');
    // Only a real "www." is dropped: a look-alike host keeps its full name.
    expect(screen.getByRole('link', { name: /^source\.synthetic\.invalid/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^wwwx\.synthetic\.invalid/ })).toBeInTheDocument();
  });

  it('shows no figure when there is none, and says the review date has passed', async () => {
    fakeApi(routes());
    renderApp('/tools/visa-charge');
    expect(await screen.findAllByText(/We do not have a fee we can show/)).toHaveLength(4);
    expect(screen.getByRole('note')).toHaveTextContent('Do not treat it as current');
  });

  it('offers a retry when the lookup fails', async () => {
    fakeApi(routes({ 'GET /tools/reference': apiError('internal') }));
    renderApp('/tools/noc');
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('shows dated English scores and their source', async () => {
    fakeApi(routes());
    renderApp('/tools/english');
    expect(await screen.findByText('Synthetic score test')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^source\.synthetic\.invalid/ })).toBeInTheDocument();
  });

  it('offers a retry if English requirements fail to load', async () => {
    fakeApi(routes({ 'GET /tools/reference': apiError('internal') }));
    renderApp('/tools/english');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the relevant visa rules and recalculates living costs', async () => {
    fakeApi(routes());
    renderApp('/tools/student-visa');
    expect(await screen.findByText('Synthetic location rule')).toBeInTheDocument();
    expect(screen.queryByText('Synthetic onshore exceptions')).not.toBeInTheDocument();
    await chooseOption(screen.getByLabelText(/Where would the application/), 'Inside Australia');
    expect(screen.getByText('Synthetic onshore exceptions')).toBeInTheDocument();
    await chooseDatePreset(screen.getByLabelText('Expected application date'), 'Today');
    await chooseOption(
      screen.getByLabelText('Current visa'),
      'Current Student visa (subclass 500)',
    );
    expect(screen.getAllByText('Synthetic location rule')).toHaveLength(2);
    await chooseOption(screen.getByLabelText(/Family applying/), 'Yes, check the exceptions');
    expect(screen.getByText('Synthetic family exception')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Partners'), { target: { value: '1' } });
    expect(screen.getByText('AUD 120.00 for the people entered above')).toBeInTheDocument();
  });

  it('converts a calendar day in both directions', async () => {
    fakeApi(routes());
    renderApp('/tools/date-converter');
    const input = await screen.findByLabelText(/AD date/);
    fireEvent.change(input, { target: { value: '2026-08-20' } });
    expect(screen.getByRole('status')).toHaveTextContent('BS: 2083-05-04');
    await chooseOption(screen.getByLabelText('Direction'), 'BS to AD');
    fireEvent.change(screen.getByLabelText(/BS date/), { target: { value: '2083-05-04' } });
    expect(screen.getByRole('status')).toHaveTextContent('AD: 2026-08-20');
  });

  it('prepares a quote from an active fee and VAT before printing', async () => {
    fakeApi(
      routes({
        'GET /fee-schedule?status=active&limit=100': SCHEDULE,
        'GET /fees/vat-terms': ok({
          vatNumber: 'SYNTHETIC-PAN-000',
          rateBasisPoints: 1300,
          packCode: 'np',
          packVersion: '0.2.0',
          unavailableReason: null,
        }),
      }),
    );
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderApp('/tools/quote');
    expect(await screen.findByText('Nothing in the quote yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Synthetic counselling fee/ }));
    expect(
      within(screen.getByRole('article', { name: 'Quote' })).getByRole('list', {
        name: 'Total for what is listed',
      }),
    ).toHaveTextContent('NPR 28,250.00');
    const button = screen.getByRole('button', { name: 'Print' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(print).toHaveBeenCalledOnce();
  });
});
