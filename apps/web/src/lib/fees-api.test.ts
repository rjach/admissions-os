import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { apiError, fakeApi, ok } from '@/test/fake-api';
import { INVOICE_ID, invoiceOf, studentFeesOf } from '@/test/synthetic-fees';
import { STUDENT_ID } from '@/test/synthetic-records';
import { ApiError } from './api-client';
import { issueInvoice, recordReceipt, recordRemittance } from './fees-actions';
import { invoiceQueryOptions, studentFeesQueryOptions } from './fees-api';

const RECEIPT_BODY = {
  amountMinor: 100,
  channel: 'esewa',
  paidOn: '2026-12-01',
  bankReference: 'SYNTHETIC-REF-000',
} as const;

describe('fee reads', () => {
  it('reads one student’s fees through its schema', async () => {
    fakeApi({ [`GET /students/${STUDENT_ID}/fees`]: ok(studentFeesOf()) });
    const fees = await new QueryClient().query(studentFeesQueryOptions(STUDENT_ID));
    expect(fees.totals.outstandingMinor).toBe(1_500_000);
  });

  it('aborts the request when the query is cancelled', async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit = {}) => {
        if (init.signal) signals.push(init.signal);
        return new Promise<Response>(() => undefined);
      }),
    );
    const queryClient = new QueryClient();
    const pending = queryClient.query(invoiceQueryOptions(INVOICE_ID)).catch(() => 'cancelled');
    await queryClient.cancelQueries({ queryKey: invoiceQueryOptions(INVOICE_ID).queryKey });
    await expect(pending).resolves.toBe('cancelled');
    expect(signals[0]?.aborted).toBe(true);
  });

  it('parses a printable invoice', async () => {
    fakeApi({ [`GET /invoices/${INVOICE_ID}`]: ok(invoiceOf()) });
    const invoice = await new QueryClient().query(invoiceQueryOptions(INVOICE_ID));
    expect(invoice.vat?.rateBasisPoints).toBe(1300);
  });
});

describe('fee changes', () => {
  it('records a receipt on its invoice and returns its number', async () => {
    const api = fakeApi({
      [`POST /invoices/${INVOICE_ID}/receipts`]: ok({ receiptId: 'r1', number: 'RCT-000002' }),
    });
    await expect(recordReceipt(INVOICE_ID, RECEIPT_BODY)).resolves.toEqual({
      receiptId: 'r1',
      number: 'RCT-000002',
    });
    expect(api.calls[0]?.body).toEqual(RECEIPT_BODY);
  });

  it.each([
    ['vat', 'vat_rate_unavailable'],
    ['retry', 'concurrent_change'],
  ])('keeps the %s refusal for the screen to word', async (path, message) => {
    fakeApi({ 'POST /invoices': apiError('conflict', [{ path, message }]) });
    const error: unknown = await issueInvoice({
      studentId: STUDENT_ID,
      lines: [{ scheduleItemId: INVOICE_ID }],
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'conflict', issues: [{ path, message }] });
  });

  it('keeps the NOC gate refusal of a remittance', async () => {
    fakeApi({
      'POST /applications/a1/remittances': apiError('conflict', [
        { path: 'noc_gate', message: 'noc_not_issued' },
      ]),
    });
    const error: unknown = await recordRemittance('a1', {
      bank: 'Synthetic Bank',
      paidOn: '2026-12-01',
      amountMinor: 100,
      currency: 'AUD',
      reference: 'SYNTHETIC-SWIFT-000',
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'conflict' });
  });
});
