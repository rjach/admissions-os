import { describe, expect, it } from 'vitest';
import { RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { ApiError } from './api-client';
import { complianceFailureMessage, PERIOD_INVALID } from './compliance-errors';
import { STORAGE_NOT_SET_UP } from './document-errors';

const FALLBACK = 'Could not save. Try again.';

function refusal(code: ApiError['code'], issues?: { path: string; message: string }[]) {
  return new ApiError({
    code,
    message: RAW_SERVER_MESSAGE,
    status: 400,
    requestId: 'req-test',
    ...(issues ? { issues } : {}),
  });
}

describe('complianceFailureMessage', () => {
  it.each([
    ['forbidden', [], 'Your role cannot do this.'],
    ['not_found', [], 'This is no longer available. Refresh the page.'],
    ['storage_not_configured', [], STORAGE_NOT_SET_UP],
    ['rate_limited', [], 'Too many requests in a short time. Wait a minute and try again.'],
    [
      'conflict',
      [{ path: 'retry', message: 'concurrent_change' }],
      'Someone changed this at the same moment. Nothing was saved. Try again.',
    ],
    [
      'conflict',
      [{ path: 'period', message: 'report_too_large' }],
      'The period holds too many records for one report. Choose a shorter period.',
    ],
    [
      'conflict',
      [{ path: 'status', message: 'closed_to_in_progress' }],
      'This complaint has moved on since you opened it. The page has been refreshed.',
    ],
    ['conflict', [], 'This changed while you were looking. Refresh the page and try again.'],
    [
      'invalid_input',
      [{ path: 'body.resolvedOn', message: 'Resolved before it was received' }],
      'The resolution date cannot be before the complaint was received.',
    ],
    [
      'invalid_input',
      [{ path: 'body.resolvedOn', message: 'The date cannot be in the future' }],
      'The resolution date cannot be after today.',
    ],
    [
      'invalid_input',
      [{ path: 'body.issuedOn', message: 'The date cannot be in the future' }],
      'The issue date cannot be after today.',
    ],
    [
      'invalid_input',
      [{ path: 'body.expiresOn', message: 'The expiry date must be after the start date' }],
      'The expiry date must be after the start date.',
    ],
    ['invalid_input', [{ path: 'query.periodEnd', message: 'x' }], PERIOD_INVALID],
    [
      'invalid_input',
      [{ path: 'body.income', message: 'One income line per currency' }],
      'Check the income lines: one line per currency, amounts of zero or more.',
    ],
    ['invalid_input', [{ path: 'body.other', message: 'x' }], 'Check the details and try again.'],
    ['internal', [], FALLBACK],
  ] as const)('gives a %s refusal its own sentence (%#)', (code, issues, sentence) => {
    const message = complianceFailureMessage(refusal(code, [...issues]), FALLBACK);
    expect(message).toBe(sentence);
    expect(message).not.toContain(RAW_SERVER_MESSAGE);
  });

  it('uses the fallback for a failure that is not from the API', () => {
    expect(complianceFailureMessage(new TypeError('offline'), FALLBACK)).toBe(FALLBACK);
  });
});
