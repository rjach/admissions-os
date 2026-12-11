import { ApiError } from './api-client';
import { NOC_RULE_CODE, refusedForNoc } from './visa-errors';
import { restrictionMessage } from './restricted-errors';

/*
  Reads refusals in the fees area. Screens switch on the error code and the
  issue path and message the API names, never on the server's text.
*/

function issuesOf(error: unknown, code: ApiError['code']) {
  if (!(error instanceof ApiError) || error.code !== code) return [];
  return error.issues ?? [];
}

function hasIssue(error: unknown, code: ApiError['code'], path: string, message?: string) {
  return issuesOf(error, code).some(
    (issue) => issue.path === path && (message === undefined || issue.message === message),
  );
}

export const VAT_RATE_UNAVAILABLE =
  'The VAT rate is not in the Nepal country pack yet, so an invoice that charges VAT cannot be issued. Tell the owner: the pack must be updated first.';

export const NOC_NOT_ISSUED = `A remittance can be recorded only after the NOC is issued and recorded on this application. Rule ${NOC_RULE_CODE}.`;

/** @returns true when an invoice was refused because the pack has no VAT rate */
export function refusedForVatRate(error: unknown): boolean {
  return hasIssue(error, 'conflict', 'vat', 'vat_rate_unavailable');
}

/** Conflicts the fees API names, each with its sentence. Checked in order. */
const CONFLICT_SENTENCES: readonly { path: string; message?: string; sentence: string }[] = [
  { path: 'vat', message: 'vat_rate_unavailable', sentence: VAT_RATE_UNAVAILABLE },
  {
    path: 'retry',
    message: 'concurrent_change',
    sentence:
      'Someone changed this student’s fees at the same moment. Nothing was saved. Try again.',
  },
  {
    path: 'invoice',
    message: 'invoice_void',
    sentence: 'This invoice is void, so nothing more can be recorded against it.',
  },
  {
    path: 'invoice',
    message: 'invoice_has_receipts',
    sentence: 'This invoice has payments recorded. Void its receipts first, then the invoice.',
  },
  {
    path: 'body.amountMinor',
    message: 'exceeds_outstanding',
    sentence:
      'This is more than is outstanding on the invoice. It may have changed; check the amount.',
  },
  {
    path: 'body.amountMinor',
    message: 'exceeds_refundable',
    sentence:
      'This is more than was received, less refunds already requested or paid. Check the amount.',
  },
  {
    path: 'receipt',
    message: 'refunds_exceed_received',
    sentence:
      'Refunds already requested or paid rely on this payment. Decline or settle them before voiding it.',
  },
  {
    path: 'receipt',
    message: 'receipt_void',
    sentence: 'This receipt is already void.',
  },
  {
    path: 'refund_status',
    sentence: 'This refund has moved on since you opened it. The list has been refreshed.',
  },
  {
    path: 'schedule_item',
    message: 'schedule_item_archived',
    sentence: 'This fee is archived. Choose a fee that is still in the schedule.',
  },
];

function conflictSentence(error: unknown): string | null {
  if (refusedForNoc(error)) return NOC_NOT_ISSUED;
  const known = CONFLICT_SENTENCES.find((entry) =>
    hasIssue(error, 'conflict', entry.path, entry.message),
  );
  return known?.sentence ?? null;
}

function invalidInputSentence(error: unknown): string {
  const issues = issuesOf(error, 'invalid_input');
  if (issues.some((issue) => issue.path.endsWith('overrideReason'))) {
    return 'Say why the fee differs from the schedule.';
  }
  if (issues.some((issue) => issue.path === 'body.paidOn')) {
    return 'The payment date cannot be after today.';
  }
  return 'Check the details and try again.';
}

/**
 * The sentence for a failed change in the fees area.
 *
 * @param error - What the mutation threw
 * @param fallback - The whole sentence when nothing more specific applies
 */
export function feeFailureMessage(error: unknown, fallback: string): string {
  // A suspension or a read-only support session is said in its own words, before anything else.
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'forbidden') return 'Your role cannot do this.';
  if (error.code === 'not_found') return 'This is no longer available. Refresh the page.';
  if (error.code === 'invalid_input') return invalidInputSentence(error);
  if (error.code === 'conflict') {
    return conflictSentence(error) ?? 'Someone changed this while you were looking. Try again.';
  }
  return fallback;
}
