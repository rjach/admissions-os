import { ORGANISATION_SUSPENDED_MESSAGE, SUPPORT_READ_ONLY_MESSAGE } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { failureSentence } from './restricted-errors';

const FALLBACK = 'Could not save. Check your connection and try again.';

function apiError(code: ApiError['code'], status: number): ApiError {
  return new ApiError({ code, message: 'raw server message', status });
}

describe('failureSentence', () => {
  it.each([
    ['organisation_suspended', ORGANISATION_SUSPENDED_MESSAGE],
    ['support_read_only', SUPPORT_READ_ONLY_MESSAGE],
  ] as const)('says the restriction’s own sentence for %s', (code, sentence) => {
    expect(failureSentence(apiError(code, 403), FALLBACK)).toBe(sentence);
  });

  it('gives the fallback for any other refusal', () => {
    expect(failureSentence(apiError('forbidden', 403), FALLBACK)).toBe(FALLBACK);
  });

  it('gives the fallback for a network failure', () => {
    expect(failureSentence(new TypeError('Failed to fetch'), FALLBACK)).toBe(FALLBACK);
  });

  it('never shows the server’s raw message', () => {
    expect(failureSentence(apiError('organisation_suspended', 403), FALLBACK)).not.toContain(
      'raw server message',
    );
  });
});
