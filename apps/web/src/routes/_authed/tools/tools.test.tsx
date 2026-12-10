import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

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
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    'GET /tools/reference': ok(REFERENCE),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('tools', () => {
  it('links the built tools and marks the English requirement as coming soon', async () => {
    fakeApi(routes());
    renderApp('/tools');
    const list = await screen.findByRole('list', { name: 'Tools' });
    expect(within(list).getAllByRole('link')).toHaveLength(3);
    expect(within(list).getByText('Coming soon')).toBeInTheDocument();
  });

  it('opens official pages in a new tab without a handle on this one', async () => {
    fakeApi(routes());
    renderApp('/tools/quick-links');
    const link = await screen.findByRole('link', { name: /NOC portal/ });
    expect(link).toHaveAttribute('href', 'https://noc.moest.gov.np/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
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
    expect(await screen.findByText(/We do not have a fee we can show/)).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Do not treat it as current');
  });

  it('offers a retry when the lookup fails', async () => {
    fakeApi(routes({ 'GET /tools/reference': apiError('internal') }));
    renderApp('/tools/noc');
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
