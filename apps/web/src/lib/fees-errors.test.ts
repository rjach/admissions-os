import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import {
  feeFailureMessage,
  NOC_NOT_ISSUED,
  refusedForVatRate,
  VAT_RATE_UNAVAILABLE,
} from './fees-errors';

const FALLBACK = 'Could not do it. Try again.';
const RAW = 'raw server message';

function apiError(code: ApiError['code'], issues?: { path: string; message: string }[]) {
  return new ApiError({ code, message: RAW, status: 400, ...(issues ? { issues } : {}) });
}

describe('feeFailureMessage', () => {
  it.each([
    [
      'vat rate missing',
      apiError('conflict', [{ path: 'vat', message: 'vat_rate_unavailable' }]),
      VAT_RATE_UNAVAILABLE,
    ],
    [
      'a lost race',
      apiError('conflict', [{ path: 'retry', message: 'concurrent_change' }]),
      expect.stringContaining('at the same moment'),
    ],
    [
      'a void invoice',
      apiError('conflict', [{ path: 'invoice', message: 'invoice_void' }]),
      expect.stringContaining('This invoice is void'),
    ],
    [
      'an invoice with receipts',
      apiError('conflict', [{ path: 'invoice', message: 'invoice_has_receipts' }]),
      expect.stringContaining('Void its receipts first'),
    ],
    [
      'more than outstanding',
      apiError('conflict', [{ path: 'body.amountMinor', message: 'exceeds_outstanding' }]),
      expect.stringContaining('more than is outstanding'),
    ],
    [
      'more than refundable',
      apiError('conflict', [{ path: 'body.amountMinor', message: 'exceeds_refundable' }]),
      expect.stringContaining('more than was received'),
    ],
    [
      'refunds rely on a receipt',
      apiError('conflict', [{ path: 'receipt', message: 'refunds_exceed_received' }]),
      expect.stringContaining('rely on this payment'),
    ],
    [
      'a void receipt',
      apiError('conflict', [{ path: 'receipt', message: 'receipt_void' }]),
      'This receipt is already void.',
    ],
    [
      'a refund that moved on',
      apiError('conflict', [{ path: 'refund_status', message: 'paid' }]),
      expect.stringContaining('has moved on'),
    ],
    [
      'an archived fee',
      apiError('conflict', [{ path: 'schedule_item', message: 'schedule_item_archived' }]),
      expect.stringContaining('This fee is archived'),
    ],
    [
      'the NOC gate',
      apiError('conflict', [
        { path: 'noc_gate', message: 'noc_not_issued' },
        { path: 'rule', message: 'np.noc-before-payment' },
      ]),
      NOC_NOT_ISSUED,
    ],
    ['an unknown conflict', apiError('conflict'), expect.stringContaining('Someone changed this')],
    [
      'a missing override reason',
      apiError('invalid_input', [{ path: 'body.lines.0.overrideReason', message: 'x' }]),
      'Say why the fee differs from the schedule.',
    ],
    [
      'a future date',
      apiError('invalid_input', [{ path: 'body.paidOn', message: 'x' }]),
      'The payment date cannot be after today.',
    ],
    ['other bad input', apiError('invalid_input'), 'Check the details and try again.'],
    ['a refused role', apiError('forbidden'), 'Your role cannot do this.'],
    [
      'a record out of scope',
      apiError('not_found'),
      'This is no longer available. Refresh the page.',
    ],
    ['a server failure', apiError('internal'), FALLBACK],
    ['a network failure', new TypeError('Failed to fetch'), FALLBACK],
  ])('words %s without the server’s message', (_case, error, expected) => {
    const message = feeFailureMessage(error, FALLBACK);
    expect(message).toEqual(expected);
    expect(message).not.toContain(RAW);
  });
});

describe('refusedForVatRate', () => {
  it('recognises the missing VAT rate and nothing else', () => {
    expect(
      refusedForVatRate(apiError('conflict', [{ path: 'vat', message: 'vat_rate_unavailable' }])),
    ).toBe(true);
    expect(
      refusedForVatRate(apiError('conflict', [{ path: 'invoice', message: 'invoice_void' }])),
    ).toBe(false);
  });
});
