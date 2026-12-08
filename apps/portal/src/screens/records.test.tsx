import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import {
  emptyPayments,
  sentAgreement,
  signedAgreement,
  STUDENT_ID,
  syntheticPayments,
  syntheticSponsorList,
} from '@/test/synthetic/portal';

const AGREEMENT_ID = sentAgreement.agreement?.id ?? '';

describe('sponsor list', () => {
  it('groups what to collect by the bank and the ward office', async () => {
    signedIn({ 'GET /portal/sponsor-list': ok(syntheticSponsorList) });
    renderApp('/sponsor-list');
    const bank = await screen.findByRole('heading', { name: 'From the bank' });
    expect(
      within(bank.closest('section') ?? document.body).getByText('Synthetic balance certificate'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'From the ward office' })).toBeInTheDocument();
    expect(screen.getByText('Issued by: Synthetic ward office')).toBeInTheDocument();
  });

  it('shows no pack notes, which are written for staff', async () => {
    const withNotes = {
      ...syntheticSponsorList,
      groups: syntheticSponsorList.groups.map((group) => ({
        ...group,
        items: group.items.map((item) => ({ ...item, notes: 'Synthetic staff note.' })),
      })),
    };
    signedIn({ 'GET /portal/sponsor-list': ok(withNotes) });
    renderApp('/sponsor-list');
    await screen.findByText('Synthetic balance certificate');
    expect(screen.queryByText('Synthetic staff note.')).not.toBeInTheDocument();
  });

  it('prints from the Print button', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    signedIn({ 'GET /portal/sponsor-list': ok(syntheticSponsorList) });
    renderApp('/sponsor-list');
    fireEvent.click(await screen.findByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledOnce();
  });

  it('says when there is nothing to collect', async () => {
    signedIn({ 'GET /portal/sponsor-list': ok({ language: 'en', groups: [] }) });
    renderApp('/sponsor-list');
    expect(
      await screen.findByRole('heading', { name: 'Nothing to collect from a bank or ward office' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
  });
});

describe('agreement', () => {
  it('shows the text as written and signs with the typed name and the tick', async () => {
    const api = signedIn({
      'GET /portal/agreement': ok(sentAgreement),
      [`POST /portal/agreement/${AGREEMENT_ID}/sign`]: () => {
        api.answer('GET /portal/agreement', ok(signedAgreement));
        return ok({
          studentId: STUDENT_ID,
          agreementId: AGREEMENT_ID,
          signedAt: '2026-12-02T09:00:00.000Z',
        });
      },
    });
    renderApp('/agreement');
    expect(await screen.findByText(/Synthetic agreement clause two/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your full name'), {
      target: { value: 'Synthetic Student' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'I have read the whole agreement.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign agreement' }));
    expect(await screen.findByText('Signed by: Synthetic Student')).toBeInTheDocument();
    expect(api.callsTo(`POST /portal/agreement/${AGREEMENT_ID}/sign`)[0]?.body).toEqual({
      typedName: 'Synthetic Student',
      confirmRead: true,
    });
  });

  it('asks for the name and the tick before signing', async () => {
    const api = signedIn({ 'GET /portal/agreement': ok(sentAgreement) });
    renderApp('/agreement');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign agreement' }));
    expect(await screen.findByText('Tick this to sign.')).toBeInTheDocument();
    expect(screen.getByText('Fill this in.')).toBeInTheDocument();
    expect(api.callsTo(`POST /portal/agreement/${AGREEMENT_ID}/sign`)).toHaveLength(0);
  });

  it('reloads when the agreement changed or was signed meanwhile', async () => {
    signedIn({
      'GET /portal/agreement': ok(sentAgreement),
      [`POST /portal/agreement/${AGREEMENT_ID}/sign`]: apiError('conflict'),
    });
    renderApp('/agreement');
    fireEvent.change(await screen.findByLabelText('Your full name'), {
      target: { value: 'Synthetic Student' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'I have read the whole agreement.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign agreement' }));
    expect(
      await screen.findByText(/This agreement was changed or signed already/),
    ).toBeInTheDocument();
  });

  it('is a printable signed copy once signed', async () => {
    signedIn({ 'GET /portal/agreement': ok(signedAgreement) });
    renderApp('/agreement');
    expect(await screen.findByText('Signed by: Synthetic Student')).toBeInTheDocument();
    expect(screen.getByText(/^Date: /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign agreement' })).not.toBeInTheDocument();
  });

  it('says when there is no agreement yet', async () => {
    signedIn({ 'GET /portal/agreement': ok({ agreement: null }) });
    renderApp('/agreement');
    expect(
      await screen.findByRole('heading', { name: 'No agreement to sign yet' }),
    ).toBeInTheDocument();
  });
});

describe('payments', () => {
  it('says payments go to the consultancy’s bank, not through this site', async () => {
    signedIn({ 'GET /portal/payments': ok(syntheticPayments) });
    renderApp('/payments');
    expect(
      await screen.findByText(
        /Payments go to Synthetic Consultancy’s bank account, not through this site/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Synthetic bank account 000-SYNTHETIC.')).toBeInTheDocument();
  });

  it('shows invoices, receipts and fees in NPR from minor units', async () => {
    signedIn({ 'GET /portal/payments': ok(syntheticPayments) });
    renderApp('/payments');
    expect(await screen.findByText('Invoice SYN-INV-0001')).toBeInTheDocument();
    expect(screen.getByText('Part paid')).toBeInTheDocument();
    expect(screen.getByText('NPR 6,300.00')).toBeInTheDocument();
    expect(screen.getByText('Receipt SYN-REC-0001')).toBeInTheDocument();
    expect(screen.getByText(/Bank transfer/)).toBeInTheDocument();
    expect(screen.getByText('VAT is added')).toBeInTheDocument();
  });

  it('shows each empty list with its picture and the missing payment details', async () => {
    signedIn({ 'GET /portal/payments': ok(emptyPayments) });
    renderApp('/payments');
    expect(await screen.findByRole('heading', { name: 'No invoices' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No receipts' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No fees listed' })).toBeInTheDocument();
    expect(screen.getByText(/has not added payment details yet/)).toBeInTheDocument();
  });
});
