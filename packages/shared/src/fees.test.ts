import { describe, expect, it } from 'vitest';
import {
  DecideRefundBodySchema,
  formatDocumentNumber,
  formatNpr,
  invoiceTotals,
  IssueInvoiceBodySchema,
  lineVatMinor,
  MAX_FEE_AMOUNT_MINOR,
  outstandingMinor,
  PAYMENT_CHANNELS,
  paymentStatusOf,
  RecordReceiptBodySchema,
  RecordRemittanceBodySchema,
  REFUND_STATUS_MACHINE,
  REFUND_STATUSES,
  refusalRefundOwedMinor,
  RequestRefundBodySchema,
  type RefundStatus,
  type RefusalRefundInvoice,
} from './fees';
import type { Role } from './permissions';
import { canMoveStage, nextStages } from './stage-machine';

const OBJECT_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

describe('lineVatMinor', () => {
  it.each<[string, number, number, number]>([
    ['zero amount', 0, 1300, 0],
    ['zero rate', 1_000_00, 0, 0],
    ['an exact amount', 1_000_00, 1300, 13_000],
    ['a half paisa, rounded up', 50, 1300, 7], // 6.5 -> 7
    ['just under a half, rounded down', 3, 1300, 0], // 0.39 -> 0
    ['just over a half, rounded up', 4, 1300, 1], // 0.52 -> 1
    ['one paisa at 50 %', 1, 5000, 1], // 0.5 -> 1
    ['the whole amount at 100 %', 12_345, 10_000, 12_345],
    ['the largest amount without float error', MAX_FEE_AMOUNT_MINOR, 1300, 13_000_000_000],
    ['an odd rate', 99_999, 1234, 12_340], // 12339.8766 -> 12340
  ])('%s', (_case, amount, rate, expected) => {
    expect(lineVatMinor(amount, rate)).toBe(expected);
  });
});

describe('invoiceTotals', () => {
  it.each<[string, { amountMinor: number; vatMinor: number }[], number, number, number]>([
    ['no lines', [], 0, 0, 0],
    ['a free line', [{ amountMinor: 0, vatMinor: 0 }], 0, 0, 0],
    [
      'lines with and without VAT, summing the rounded line VAT',
      [
        { amountMinor: 50, vatMinor: 7 },
        { amountMinor: 50, vatMinor: 7 },
        { amountMinor: 2_500_00, vatMinor: 0 },
      ],
      2_501_00,
      14,
      2_501_14,
    ],
  ])('%s', (_case, lines, subtotal, vat, total) => {
    expect(invoiceTotals(lines)).toEqual({
      subtotalMinor: subtotal,
      vatMinor: vat,
      totalMinor: total,
    });
  });

  it('rounds per line, not on the sum (two half-paisa lines give 14, not 13)', () => {
    const lines = [50, 50].map((amount) => ({
      amountMinor: amount,
      vatMinor: lineVatMinor(amount, 1300),
    }));
    expect(invoiceTotals(lines).vatMinor).toBe(14);
    expect(lineVatMinor(100, 1300)).toBe(13);
  });
});

describe('outstandingMinor and paymentStatusOf', () => {
  it.each<[number, number, number, string]>([
    [10_000, 0, 10_000, 'unpaid'],
    [10_000, 1, 9_999, 'part_paid'],
    [10_000, 9_999, 1, 'part_paid'],
    [10_000, 10_000, 0, 'paid'],
    [0, 0, 0, 'paid'],
    [10_000, 12_000, 0, 'paid'],
  ])('total %i with %i received leaves %i, %s', (total, received, outstanding, status) => {
    expect(outstandingMinor(total, received)).toBe(outstanding);
    expect(paymentStatusOf(total, received)).toBe(status);
  });
});

describe('refusalRefundOwedMinor', () => {
  const invoice = (
    totalMinor: number,
    receivedMinor: number,
    lines: [number, number][],
  ): RefusalRefundInvoice => ({
    totalMinor,
    receivedMinor,
    lines: lines.map(([lineTotal, bps]) => ({ totalMinor: lineTotal, refusalRefundBps: bps })),
  });

  it.each<[string, RefusalRefundInvoice[], number, number]>([
    ['no invoices', [], 0, 0],
    ['nothing received', [invoice(10_000, 0, [[10_000, 5000]])], 0, 0],
    ['a zero-total invoice', [invoice(0, 0, [[0, 10_000]])], 0, 0],
    ['fully paid, half refundable', [invoice(10_000, 10_000, [[10_000, 5000]])], 0, 5_000],
    ['fully paid, nothing refundable', [invoice(10_000, 10_000, [[10_000, 0]])], 0, 0],
    ['fully paid, all refundable', [invoice(10_000, 10_000, [[10_000, 10_000]])], 0, 10_000],
    // 3333 × (10000 × 5000) / 10000 / 10000 = 1666.5 -> 1666
    ['part paid, rounded down', [invoice(10_000, 3_333, [[10_000, 5000]])], 0, 1_666],
    [
      // Lines 6000 at 100 % and 4000 at 0 %: weighted 60,000,000. 5000 × 60,000,000 / 10000 / 10000 = 3000
      'mixed lines weighted by line total',
      [
        invoice(10_000, 5_000, [
          [6_000, 10_000],
          [4_000, 0],
        ]),
      ],
      0,
      3_000,
    ],
    [
      // Each invoice is rounded down on its own: 1 × 15000 / 3 / 10000 = 0.5 -> 0, twice.
      // Summing before rounding would give 1.
      'rounds each invoice, then sums',
      [invoice(3, 1, [[3, 5000]]), invoice(3, 1, [[3, 5000]])],
      0,
      0,
    ],
    ['less refunds paid', [invoice(10_000, 10_000, [[10_000, 5000]])], 2_000, 3_000],
    ['never below zero', [invoice(10_000, 10_000, [[10_000, 5000]])], 9_000, 0],
    [
      'large amounts stay exact',
      [invoice(MAX_FEE_AMOUNT_MINOR, MAX_FEE_AMOUNT_MINOR, [[MAX_FEE_AMOUNT_MINOR, 9_999]])],
      0,
      99_990_000_000,
    ],
  ])('%s', (_case, invoices, refundsPaid, expected) => {
    expect(refusalRefundOwedMinor(invoices, refundsPaid)).toBe(expected);
  });
});

describe('formatDocumentNumber', () => {
  it.each<['invoice' | 'receipt', number, string]>([
    ['invoice', 1, 'INV-000001'],
    ['receipt', 42, 'RCT-000042'],
    ['invoice', 1_234_567, 'INV-1234567'],
  ])('%s %i is %s', (kind, sequence, expected) => {
    expect(formatDocumentNumber(kind, sequence)).toBe(expected);
  });
});

describe('formatNpr', () => {
  it.each<[number, string]>([
    [0, 'Rs 0.00'],
    [5, 'Rs 0.05'],
    [2_500_00, 'Rs 2,500.00'],
    [25_00_000_00, 'Rs 25,00,000.00'],
    [1_23_45_678_90, 'Rs 1,23,45,678.90'],
  ])('%i paisa is %s', (amount, expected) => {
    expect(formatNpr(amount)).toBe(expected);
  });
});

describe('REFUND_STATUS_MACHINE', () => {
  it('has a row for every status', () => {
    expect(Object.keys(REFUND_STATUS_MACHINE).sort()).toEqual([...REFUND_STATUSES].sort());
  });

  it.each<[RefundStatus, RefundStatus, Role]>([
    ['requested', 'approved', 'owner'],
    ['requested', 'declined', 'owner'],
    ['approved', 'paid', 'owner'],
    ['approved', 'paid', 'finance'],
  ])('allows %s -> %s for a %s', (from, to, role) => {
    expect(canMoveStage(REFUND_STATUS_MACHINE, from, to, role)).toBe(true);
  });

  it.each<[RefundStatus, RefundStatus, Role]>([
    ['requested', 'approved', 'finance'],
    ['requested', 'approved', 'branch_manager'],
    ['requested', 'paid', 'owner'],
    ['approved', 'paid', 'branch_manager'],
    ['approved', 'declined', 'owner'],
  ])('refuses %s -> %s for a %s', (from, to, role) => {
    expect(canMoveStage(REFUND_STATUS_MACHINE, from, to, role)).toBe(false);
  });

  it.each<RefundStatus>(['declined', 'paid'])('treats %s as final', (status) => {
    expect(nextStages(REFUND_STATUS_MACHINE, status, 'owner')).toEqual([]);
  });
});

describe('schemas', () => {
  it('has no cash channel', () => {
    expect(PAYMENT_CHANNELS).not.toContain('cash');
    expect(
      RecordReceiptBodySchema.safeParse({
        amountMinor: 100,
        channel: 'cash',
        paidOn: '2026-12-01',
        bankReference: 'SYNTH-REF',
      }).success,
    ).toBe(false);
  });

  it('requires a bank reference on a receipt', () => {
    expect(
      RecordReceiptBodySchema.safeParse({
        amountMinor: 100,
        channel: 'esewa',
        paidOn: '2026-12-01',
        bankReference: '  ',
      }).success,
    ).toBe(false);
  });

  it.each([0, -1, 1.5])('refuses a receipt of %s', (amountMinor) => {
    expect(
      RecordReceiptBodySchema.safeParse({
        amountMinor,
        channel: 'esewa',
        paidOn: '2026-12-01',
        bankReference: 'SYNTH-REF',
      }).success,
    ).toBe(false);
  });

  it('refuses an override reason without a changed amount', () => {
    expect(
      IssueInvoiceBodySchema.safeParse({
        studentId: OBJECT_ID,
        lines: [{ scheduleItemId: OBJECT_ID, overrideReason: 'Synthetic reason' }],
      }).success,
    ).toBe(false);
  });

  it('refuses an invoice with no lines and one with an orgId', () => {
    expect(IssueInvoiceBodySchema.safeParse({ studentId: OBJECT_ID, lines: [] }).success).toBe(
      false,
    );
    expect(
      IssueInvoiceBodySchema.safeParse({
        studentId: OBJECT_ID,
        orgId: OBJECT_ID,
        lines: [{ scheduleItemId: OBJECT_ID }],
      }).success,
    ).toBe(false);
  });

  it('needs a note for a refund reason of other, and for a decline', () => {
    expect(
      RequestRefundBodySchema.safeParse({ amountMinor: 1, reasonCategory: 'other' }).success,
    ).toBe(false);
    expect(
      RequestRefundBodySchema.safeParse({ amountMinor: 1, reasonCategory: 'visa_refused' }).success,
    ).toBe(true);
    expect(DecideRefundBodySchema.safeParse({ decision: 'declined' }).success).toBe(false);
    expect(DecideRefundBodySchema.safeParse({ decision: 'approved' }).success).toBe(true);
  });

  it.each(['aud', 'AU', 'AUDX', '$'])('refuses a remittance currency of %s', (currency) => {
    expect(
      RecordRemittanceBodySchema.safeParse({
        bank: 'Synthetic Bank',
        paidOn: '2026-12-01',
        amountMinor: 100,
        currency,
        reference: 'SYNTH-REF',
      }).success,
    ).toBe(false);
  });
});
